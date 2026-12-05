from flask import Flask, render_template, request, jsonify
import sqlite3
import calendar
from datetime import date, datetime
from pathlib import Path

app = Flask(__name__)

DATABASE = Path(__file__).parent / "fitflow.db"


# ---------------------------------------
# DATABASE CONNECTION
# ---------------------------------------

def get_db():
    connection = sqlite3.connect(DATABASE)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


# ---------------------------------------
# DATE AND MEMBERSHIP HELPERS
# ---------------------------------------

PLAN_MONTHS = {
    "Monthly": 1,
    "Quarterly": 3,
    "Yearly": 12
}


def add_months(start_date, months):
    month_index = start_date.month - 1 + months
    year = start_date.year + month_index // 12
    month = month_index % 12 + 1

    day = min(
        start_date.day,
        calendar.monthrange(year, month)[1]
    )

    return date(year, month, day)


def calculate_expiry(start_date, plan):
    months = PLAN_MONTHS.get(plan)

    if months is None:
        raise ValueError("Please select a valid membership plan.")

    return add_months(start_date, months).isoformat()


def get_member_status(expiry_date):
    expiry = date.fromisoformat(expiry_date)
    days_left = (expiry - date.today()).days

    if days_left < 0:
        return "Expired"

    if days_left <= 2:
        return "Expiring"

    return "Active"


def member_to_dict(row):
    member = dict(row)

    member["status"] = get_member_status(member["expiry_date"])
    member["start"] = member["start_date"]
    member["expiry"] = member["expiry_date"]

    return member


def validate_member_data(data):
    name = str(data.get("name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    plan = str(data.get("plan", "")).strip()
    paid = str(data.get("paid", "Pending")).strip()

    try:
        amount = float(data.get("amount", 0))
    except (TypeError, ValueError):
        raise ValueError("Enter a valid membership fee.")

    start_date = str(data.get("start_date", "")).strip()

    if not name:
        raise ValueError("Member name is required.")

    if not phone:
        raise ValueError("Phone number is required.")

    if plan not in PLAN_MONTHS:
        raise ValueError("Select Monthly, Quarterly, or Yearly.")

    if paid not in ("Paid", "Pending"):
        raise ValueError("Payment status must be Paid or Pending.")

    if amount < 0:
        raise ValueError("Fee cannot be negative.")

    try:
        date.fromisoformat(start_date)
    except ValueError:
        raise ValueError("Enter a valid membership start date.")

    expiry_date = calculate_expiry(
        date.fromisoformat(start_date),
        plan
    )

    return {
        "name": name,
        "phone": phone,
        "plan": plan,
        "amount": amount,
        "start_date": start_date,
        "expiry_date": expiry_date,
        "paid": paid
    }


# ---------------------------------------
# CREATE DATABASE TABLES
# ---------------------------------------

def create_tables():
    connection = get_db()

    connection.execute("""
        CREATE TABLE IF NOT EXISTS members (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL,
            plan TEXT NOT NULL,
            amount REAL NOT NULL,
            start_date TEXT NOT NULL,
            expiry_date TEXT NOT NULL,
            paid TEXT NOT NULL DEFAULT 'Pending'
        )
    """)

    connection.execute("""
        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            member_id INTEGER NOT NULL,
            member_name TEXT NOT NULL,
            plan TEXT NOT NULL,
            amount REAL NOT NULL,
            payment_date TEXT NOT NULL,
            FOREIGN KEY (member_id) REFERENCES members(id)
                ON DELETE CASCADE
        )
    """)

    # Add missing columns if an older database is being used.
    member_columns = {
        row["name"]
        for row in connection.execute(
            "PRAGMA table_info(members)"
        ).fetchall()
    }

    if "paid" not in member_columns:
        connection.execute(
            "ALTER TABLE members ADD COLUMN paid TEXT NOT NULL DEFAULT 'Pending'"
        )

    payment_columns = {
        row["name"]
        for row in connection.execute(
            "PRAGMA table_info(payments)"
        ).fetchall()
    }

    if "member_name" not in payment_columns:
        connection.execute(
            "ALTER TABLE payments ADD COLUMN member_name TEXT NOT NULL DEFAULT ''"
        )

    connection.commit()
    connection.close()


# ---------------------------------------
# DASHBOARD DATA
# ---------------------------------------

@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/dashboard", methods=["GET"])
def dashboard():
    connection = get_db()

    members = connection.execute(
        "SELECT * FROM members"
    ).fetchall()

    total_members = len(members)
    active_members = 0
    expiring_members = 0
    expired_members = 0
    pending_payments = 0

    for row in members:
        member = member_to_dict(row)

        if member["status"] == "Active":
            active_members += 1
        elif member["status"] == "Expiring":
            expiring_members += 1
        elif member["status"] == "Expired":
            expired_members += 1

        if member["paid"] == "Pending":
            pending_payments += 1

    payment_summary = connection.execute("""
        SELECT
            COALESCE(SUM(amount), 0) AS revenue,
            COUNT(*) AS transactions
        FROM payments
    """).fetchone()

    connection.close()

    return jsonify({
        "total_members": total_members,
        "active_members": active_members,
        "expiring_members": expiring_members,
        "expired_members": expired_members,
        "pending_payments": pending_payments,
        "revenue": payment_summary["revenue"],
        "transactions": payment_summary["transactions"]
    })


# ---------------------------------------
# GET AND ADD MEMBERS
# ---------------------------------------

@app.route("/api/members", methods=["GET"])
def get_members():
    connection = get_db()

    rows = connection.execute("""
        SELECT * FROM members
        ORDER BY id DESC
    """).fetchall()

    connection.close()

    return jsonify([member_to_dict(row) for row in rows])


@app.route("/api/members", methods=["POST"])
def add_member():
    data = request.get_json(silent=True) or {}

    try:
        member = validate_member_data(data)

        connection = get_db()

        cursor = connection.execute("""
            INSERT INTO members (
                name, phone, plan, amount,
                start_date, expiry_date, paid
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (
            member["name"],
            member["phone"],
            member["plan"],
            member["amount"],
            member["start_date"],
            member["expiry_date"],
            member["paid"]
        ))

        member_id = cursor.lastrowid

        # Record a payment only when the member is marked Paid.
        if member["paid"] == "Paid":
            connection.execute("""
                INSERT INTO payments (
                    member_id, member_name, plan,
                    amount, payment_date
                )
                VALUES (?, ?, ?, ?, ?)
            """, (
                member_id,
                member["name"],
                member["plan"],
                member["amount"],
                date.today().isoformat()
            ))

        connection.commit()
        connection.close()

        return jsonify({
            "message": "Member added successfully.",
            "id": member_id
        }), 201

    except ValueError as error:
        return jsonify({"error": str(error)}), 400


# ---------------------------------------
# EDIT MEMBER
# ---------------------------------------

@app.route("/api/members/<int:member_id>", methods=["PUT"])
def update_member(member_id):
    data = request.get_json(silent=True) or {}

    try:
        member = validate_member_data(data)

        connection = get_db()

        old_member = connection.execute(
            "SELECT * FROM members WHERE id = ?",
            (member_id,)
        ).fetchone()

        if old_member is None:
            connection.close()
            return jsonify({"error": "Member not found."}), 404

        # If the member changes from Pending to Paid,
        # add a new transaction to the payment history.
        became_paid = (
            old_member["paid"] == "Pending"
            and member["paid"] == "Paid"
        )

        connection.execute("""
            UPDATE members
            SET name = ?, phone = ?, plan = ?,
                amount = ?, start_date = ?,
                expiry_date = ?, paid = ?
            WHERE id = ?
        """, (
            member["name"],
            member["phone"],
            member["plan"],
            member["amount"],
            member["start_date"],
            member["expiry_date"],
            member["paid"],
            member_id
        ))

        if became_paid:
            connection.execute("""
                INSERT INTO payments (
                    member_id, member_name, plan,
                    amount, payment_date
                )
                VALUES (?, ?, ?, ?, ?)
            """, (
                member_id,
                member["name"],
                member["plan"],
                member["amount"],
                date.today().isoformat()
            ))

        connection.commit()
        connection.close()

        return jsonify({"message": "Member updated successfully."})

    except ValueError as error:
        return jsonify({"error": str(error)}), 400


# ---------------------------------------
# DELETE MEMBER
# ---------------------------------------

@app.route("/api/members/<int:member_id>", methods=["DELETE"])
def delete_member(member_id):
    connection = get_db()

    existing = connection.execute(
        "SELECT id FROM members WHERE id = ?",
        (member_id,)
    ).fetchone()

    if existing is None:
        connection.close()
        return jsonify({"error": "Member not found."}), 404

    connection.execute(
        "DELETE FROM payments WHERE member_id = ?",
        (member_id,)
    )

    connection.execute(
        "DELETE FROM members WHERE id = ?",
        (member_id,)
    )

    connection.commit()
    connection.close()

    return jsonify({"message": "Member deleted successfully."})


# ---------------------------------------
# PAYMENT HISTORY
# ---------------------------------------

@app.route("/api/payments", methods=["GET"])
def get_payments():
    connection = get_db()

    rows = connection.execute("""
        SELECT * FROM payments
        ORDER BY id DESC
    """).fetchall()

    connection.close()

    return jsonify([dict(row) for row in rows])


# ---------------------------------------
# RECORD PAYMENT / RENEW MEMBERSHIP
# ---------------------------------------

@app.route("/api/payments", methods=["POST"])
def record_payment():
    data = request.get_json(silent=True) or {}

    try:
        member_id = int(data.get("member_id"))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid member ID."}), 400

    connection = get_db()

    member = connection.execute(
        "SELECT * FROM members WHERE id = ?",
        (member_id,)
    ).fetchone()

    if member is None:
        connection.close()
        return jsonify({"error": "Member not found."}), 404

    today = date.today()
    old_expiry = date.fromisoformat(member["expiry_date"])

    # Renew from the existing expiry date if it is still valid.
    # If it has expired, renew from today.
    renewal_start = max(old_expiry, today)

    new_expiry = calculate_expiry(
        renewal_start,
        member["plan"]
    )

    connection.execute("""
        UPDATE members
        SET expiry_date = ?, paid = 'Paid'
        WHERE id = ?
    """, (new_expiry, member_id))

    connection.execute("""
        INSERT INTO payments (
            member_id, member_name, plan,
            amount, payment_date
        )
        VALUES (?, ?, ?, ?, ?)
    """, (
        member_id,
        member["name"],
        member["plan"],
        member["amount"],
        today.isoformat()
    ))

    connection.commit()
    connection.close()

    return jsonify({
        "message": "Payment recorded and membership renewed.",
        "new_expiry": new_expiry
    })


# ---------------------------------------
# RUN APPLICATION
# ---------------------------------------

if __name__ == "__main__":
    create_tables()
    app.run(debug=True)