import os
import sqlite3
import calendar
from datetime import date
from functools import wraps
from pathlib import Path

from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__)
app.secret_key = os.environ.get(
    "FLASK_SECRET_KEY",
    "barbarik-local-demo-secret-change-before-deployment"
)
DATABASE = Path(__file__).parent / "fitflow.db"

ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD_HASH = os.environ.get(
    "ADMIN_PASSWORD_HASH",
    generate_password_hash("Barbarik@123")
)

PLAN_MONTHS = {"Monthly": 1, "Quarterly": 3, "Yearly": 12}


def get_db():
    db = sqlite3.connect(DATABASE)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def create_tables():
    db = get_db()
    db.execute("""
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
    db.execute("""
        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            member_id INTEGER NOT NULL,
            member_name TEXT NOT NULL DEFAULT '',
            plan TEXT NOT NULL,
            amount REAL NOT NULL,
            payment_date TEXT NOT NULL,
            FOREIGN KEY(member_id) REFERENCES members(id) ON DELETE CASCADE
        )
    """)

    # Add required columns without deleting existing records.
    member_cols = {
        r["name"] for r in db.execute("PRAGMA table_info(members)")
    }
    if "paid" not in member_cols:
        db.execute(
            "ALTER TABLE members ADD COLUMN paid TEXT NOT NULL DEFAULT 'Pending'"
        )

    payment_cols = {
        r["name"] for r in db.execute("PRAGMA table_info(payments)")
    }
    if "member_name" not in payment_cols:
        db.execute(
            "ALTER TABLE payments ADD COLUMN member_name TEXT NOT NULL DEFAULT ''"
        )

    db.commit()
    db.close()


create_tables()


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if not session.get("logged_in"):
            if request.path.startswith("/api/"):
                return jsonify({"error": "Please log in again."}), 401
            return redirect(url_for("login"))
        return view(*args, **kwargs)
    return wrapped


@app.route("/login", methods=["GET", "POST"])
def login():
    if session.get("logged_in"):
        return redirect(url_for("home"))

    error = None
    username = ""

    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")

        if (
            username == ADMIN_USERNAME
            and check_password_hash(ADMIN_PASSWORD_HASH, password)
        ):
            session.clear()
            session["logged_in"] = True
            session["username"] = ADMIN_USERNAME
            return redirect(url_for("home"))

        error = "Incorrect username or password."

    return render_template("login.html", error=error, username=username)


@app.route("/logout")
@login_required
def logout():
    session.clear()
    return redirect(url_for("login"))


def add_months(start, months):
    month_index = start.month - 1 + months
    year = start.year + month_index // 12
    month = month_index % 12 + 1
    day = min(start.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def calculate_expiry(start, plan):
    if plan not in PLAN_MONTHS:
        raise ValueError("Choose a valid membership plan.")
    return add_months(start, PLAN_MONTHS[plan]).isoformat()


def get_status(expiry_text):
    try:
        days_left = (date.fromisoformat(expiry_text) - date.today()).days
    except (TypeError, ValueError):
        return "Expired"

    if days_left < 0:
        return "Expired"
    if days_left <= 2:
        return "Expiring"
    return "Active"


def member_dict(row):
    item = dict(row)
    item["status"] = get_status(item["expiry_date"])
    item["start"] = item["start_date"]
    item["expiry"] = item["expiry_date"]
    return item


def validate_member(data):
    name = str(data.get("name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    plan = str(data.get("plan", "")).strip()
    paid = str(data.get("paid", "Pending")).strip()

    if not name or not phone:
        raise ValueError("Name and phone number are required.")

    if plan not in PLAN_MONTHS:
        raise ValueError("Choose Monthly, Quarterly or Yearly.")

    if paid not in ("Paid", "Pending"):
        raise ValueError("Payment status must be Paid or Pending.")

    try:
        amount = float(data.get("amount", 0))
        start = date.fromisoformat(str(data.get("start_date", "")))
    except (TypeError, ValueError):
        raise ValueError("Enter a valid fee and start date.")

    if amount < 0:
        raise ValueError("Fee cannot be negative.")

    return {
        "name": name,
        "phone": phone,
        "plan": plan,
        "amount": amount,
        "start_date": start.isoformat(),
        "expiry_date": calculate_expiry(start, plan),
        "paid": paid
    }


def save_payment(db, member_id, name, plan, amount, paid_on=None):
    db.execute("""
        INSERT INTO payments(
            member_id, member_name, plan, amount, payment_date
        )
        VALUES (?, ?, ?, ?, ?)
    """, (
        member_id,
        name,
        plan,
        amount,
        (paid_on or date.today()).isoformat()
    ))


@app.route("/")
@login_required
def home():
    return render_template("index.html")


@app.route("/api/dashboard")
@login_required
def dashboard():
    db = get_db()
    rows = db.execute("SELECT * FROM members").fetchall()

    counts = {
        "total_members": len(rows),
        "active_members": 0,
        "expiring_members": 0,
        "expired_members": 0,
        "pending_payments": 0
    }

    status_map = {
        "Active": "active_members",
        "Expiring": "expiring_members",
        "Expired": "expired_members"
    }

    for row in rows:
        member = member_dict(row)
        key = status_map.get(member["status"], "expired_members")
        counts[key] += 1

        if member["paid"] == "Pending":
            counts["pending_payments"] += 1

    summary = db.execute("""
        SELECT
            COALESCE(SUM(amount), 0) revenue,
            COUNT(*) transactions
        FROM payments
    """).fetchone()

    db.close()

    counts["revenue"] = summary["revenue"]
    counts["transactions"] = summary["transactions"]

    return jsonify(counts)


@app.route("/api/members", methods=["GET", "POST"])
@login_required
def members_api():
    if request.method == "GET":
        db = get_db()
        rows = db.execute(
            "SELECT * FROM members ORDER BY id DESC"
        ).fetchall()
        db.close()
        return jsonify([member_dict(row) for row in rows])

    try:
        member = validate_member(request.get_json(silent=True) or {})
        db = get_db()

        cursor = db.execute("""
            INSERT INTO members(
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

        if member["paid"] == "Paid":
            save_payment(
                db,
                member_id,
                member["name"],
                member["plan"],
                member["amount"]
            )

        db.commit()
        db.close()

        return jsonify({
            "message": "Member added.",
            "id": member_id
        }), 201

    except ValueError as error:
        return jsonify({"error": str(error)}), 400


@app.route("/api/members/<int:member_id>", methods=["PUT", "DELETE"])
@login_required
def member_item(member_id):
    db = get_db()

    old = db.execute(
        "SELECT * FROM members WHERE id = ?",
        (member_id,)
    ).fetchone()

    if old is None:
        db.close()
        return jsonify({"error": "Member not found."}), 404

    if request.method == "DELETE":
        # ON DELETE CASCADE handles payments automatically, but keeping explicit delete for safety on legacy DBs
        db.execute("DELETE FROM payments WHERE member_id = ?", (member_id,))
        db.execute("DELETE FROM members WHERE id = ?", (member_id,))
        db.commit()
        db.close()

        return jsonify({
            "message": "Member and their payment history deleted."
        })

    try:
        member = validate_member(request.get_json(silent=True) or {})

        became_paid = (
            old["paid"] == "Pending"
            and member["paid"] == "Paid"
        )

        if became_paid:
            renewal_start = max(
                date.fromisoformat(old["expiry_date"]),
                date.today()
            )
            member["expiry_date"] = calculate_expiry(
                renewal_start,
                member["plan"]
            )

        db.execute("""
            UPDATE members
            SET name = ?, phone = ?, plan = ?, amount = ?,
                start_date = ?, expiry_date = ?, paid = ?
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

        # Keep historical payment records synced if member name changed
        if old["name"] != member["name"]:
            db.execute(
                "UPDATE payments SET member_name = ? WHERE member_id = ?",
                (member["name"], member_id)
            )

        if became_paid:
            save_payment(
                db,
                member_id,
                member["name"],
                member["plan"],
                member["amount"]
            )

        db.commit()
        db.close()

        return jsonify({"message": "Member updated."})

    except ValueError as error:
        db.close()
        return jsonify({"error": str(error)}), 400


@app.route("/api/payments", methods=["GET", "POST"])
@login_required
def payments_api():
    db = get_db()

    if request.method == "GET":
        rows = db.execute("""
            SELECT p.*, COALESCE(m.name, p.member_name) AS member_name
            FROM payments p
            LEFT JOIN members m ON p.member_id = m.id
            ORDER BY p.id DESC
        """).fetchall()

        db.close()
        return jsonify([dict(row) for row in rows])

    data = request.get_json(silent=True) or {}

    try:
        member_id = int(data.get("member_id"))
    except (TypeError, ValueError):
        db.close()
        return jsonify({"error": "Invalid member ID."}), 400

    member = db.execute(
        "SELECT * FROM members WHERE id = ?",
        (member_id,)
    ).fetchone()

    if member is None:
        db.close()
        return jsonify({"error": "Member not found."}), 404

    renewal_from = max(
        date.fromisoformat(member["expiry_date"]),
        date.today()
    )

    new_expiry = calculate_expiry(
        renewal_from,
        member["plan"]
    )

    db.execute("""
        UPDATE members
        SET expiry_date = ?, paid = 'Paid'
        WHERE id = ?
    """, (new_expiry, member_id))

    save_payment(
        db,
        member_id,
        member["name"],
        member["plan"],
        member["amount"]
    )

    db.commit()
    db.close()

    return jsonify({
        "message": "Payment recorded and membership renewed.",
        "new_expiry": new_expiry
    })


if __name__ == "__main__":
    app.run(debug=True)
