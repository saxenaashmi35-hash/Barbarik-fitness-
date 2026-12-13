const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

let members = [];
let payments = [];
let dashboardData = {};
let toastTimer;

// ------------------------------
// BASIC HELPER FUNCTIONS
// ------------------------------

function money(value) {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0
    }).format(Number(value || 0));
}

function safe(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function prettyDate(value) {
    if (!value) return "—";

    return new Date(value + "T00:00:00").toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function showToast(message, type = "success") {
    const toast = $("#toast");

    toast.textContent = message;
    toast.classList.remove("error");
    if (type === "error") {
        toast.classList.add("error");
    }
    toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}

// ------------------------------
// API CONNECTION
// ------------------------------

async function api(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });

    if (response.status === 401) {
        window.location.href = "/login";
        throw new Error("Your session has expired.");
    }

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(result.error || "Something went wrong.");
    }

    return result;
}

// ------------------------------
// PAGE NAVIGATION
// ------------------------------

function navigate(page) {
    $$(".page-section").forEach(section => {
        section.classList.remove("active");
    });

    const selectedPage = $("#" + page + "Page");

    if (!selectedPage) return;

    selectedPage.classList.add("active");

    $$(".nav-link").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    const titles = {
        dashboard: "Dashboard",
        members: "Members",
        payments: "Payments",
        automation: "Automation"
    };

    $("#pageTitle").textContent = titles[page] || "Dashboard";

    if (page === "automation") {
        fillReminderSelect();
    }
}

// ------------------------------
// STATUS AND PAYMENT CLASSES
// ------------------------------

function statusClass(status) {
    if (status === "Active") return "active-badge";
    if (status === "Expiring") return "expiring-badge";

    return "expired-badge";
}

function paymentClass(status) {
    return status === "Paid"
        ? "paid-badge"
        : "pending-badge";
}

// ------------------------------
// LOAD DATA FROM PYTHON
// ------------------------------

async function loadData() {
    try {
        const [dashboard, memberList, paymentList] = await Promise.all([
            api("/api/dashboard"),
            api("/api/members"),
            api("/api/payments")
        ]);

        dashboardData = dashboard;
        members = memberList;
        payments = paymentList;

        renderAll();

    } catch (error) {
        showToast(error.message, "error");
    }
}

function renderAll() {
    renderDashboard();
    renderMembers();
    renderPayments();
    fillReminderSelect();
}

// ------------------------------
// DASHBOARD
// ------------------------------

function renderDashboard() {
    const data = dashboardData;

    $("#totalMembers").textContent = data.total_members || 0;
    $("#activeMembers").textContent = data.active_members || 0;
    $("#expiringMembers").textContent = data.expiring_members || 0;
    $("#expiredMembers").textContent = data.expired_members || 0;
    $("#pendingPayments").textContent = data.pending_payments || 0;

    $("#totalRevenue").textContent = money(data.revenue);

    $("#snapshotActive").textContent = data.active_members || 0;
    $("#snapshotExpiring").textContent = data.expiring_members || 0;
    $("#snapshotExpired").textContent = data.expired_members || 0;

    const recentBody = $("#recentMembers");
    if (recentBody) {
        const recent = members.slice(0, 5);

        recentBody.innerHTML = recent.length
            ? recent.map(member => `
                <tr>
                    <td>
                        <div class="table-profile-cell">
                            <div class="table-avatar">${safe(member.name.charAt(0).toUpperCase())}</div>
                            <div>
                                <strong>${safe(member.name)}</strong>
                                <span class="muted">${safe(member.phone)}</span>
                            </div>
                        </div>
                    </td>
                    <td>${safe(member.plan)}</td>
                    <td>${prettyDate(member.start_date)}</td>
                    <td>
                        <span class="badge ${statusClass(member.status)}">
                            ${safe(member.status)}
                        </span>
                    </td>
                    <td>
                        <span class="badge ${paymentClass(member.paid)}">
                            ${safe(member.paid)}
                        </span>
                    </td>
                </tr>
            `).join("")
            : `
                <tr>
                    <td colspan="5" class="empty-state">No members added yet.</td>
                </tr>
            `;
    }
}

// ------------------------------
// MEMBERS TABLE
// ------------------------------

function renderMembers() {
    const query = $("#memberSearch").value.trim().toLowerCase();
    const status = $("#statusFilter").value;
    const plan = $("#planFilter").value;

    const filtered = members.filter(member => {
        const matchesSearch =
            !query ||
            member.name.toLowerCase().includes(query) ||
            member.phone.toLowerCase().includes(query) ||
            String(member.id).includes(query);

        const matchesStatus =
            status === "All" || member.status === status;

        const matchesPlan =
            plan === "All" || member.plan === plan;

        return matchesSearch && matchesStatus && matchesPlan;
    });

    $("#memberCountLabel").textContent =
        `${filtered.length} of ${members.length} members`;

    $("#membersTable").innerHTML = filtered.length
        ? filtered.map(member => `
            <tr>
                <td>
                    <div class="table-profile-cell">
                        <div class="table-avatar">${safe(member.name.charAt(0).toUpperCase())}</div>
                        <div>
                            <strong>${safe(member.name)}</strong>
                            <small class="muted">ID #${member.id}</small>
                        </div>
                    </div>
                </td>

                <td>${safe(member.phone)}</td>
                <td>${safe(member.plan)}</td>
                <td>${money(member.amount)}</td>
                <td>${prettyDate(member.expiry_date)}</td>

                <td>
                    <span class="badge ${statusClass(member.status)}">
                        ${safe(member.status)}
                    </span>
                </td>

                <td>
                    <span class="badge ${paymentClass(member.paid)}">
                        ${safe(member.paid)}
                    </span>
                </td>

                <td>
                    <div class="table-action-group">
                        <button type="button" class="icon-btn edit-btn" data-edit="${member.id}" aria-label="Edit Member">
                            <i class="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button type="button" class="icon-btn delete-btn" data-delete="${member.id}" aria-label="Delete Member">
                            <i class="fa-solid fa-trash-can"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `).join("")
        : `
            <tr>
                <td colspan="8" class="empty-state">
                    No matching members found.
                </td>
            </tr>
        `;
}

// ------------------------------
// PAYMENTS PAGE
// ------------------------------

function renderPayments() {
    const pending = members.filter(member => {
        return member.paid === "Pending";
    });

    $("#paymentRevenue").textContent = money(dashboardData.revenue);
    $("#transactionCount").textContent = dashboardData.transactions || 0;
    $("#pendingCount").textContent = pending.length;
    $("#pendingListCount").textContent = `${pending.length} pending`;

    $("#pendingMembersTable").innerHTML = pending.length
        ? pending.map(member => `
            <tr>
                <td>
                    <div class="table-profile-cell">
                        <div class="table-avatar">${safe(member.name.charAt(0).toUpperCase())}</div>
                        <div>
                            <strong>${safe(member.name)}</strong>
                        </div>
                    </div>
                </td>

                <td>${safe(member.phone)}</td>
                <td>${safe(member.plan)}</td>
                <td>${money(member.amount)}</td>
                <td>${prettyDate(member.start_date)}</td>

                <td>
                    <button
                        type="button"
                        class="primary-btn table-action-btn"
                        data-pay="${member.id}"
                    >
                        <i class="fa-solid fa-credit-card"></i> Record payment
                    </button>
                </td>
            </tr>
        `).join("")
        : `
            <tr>
                <td colspan="6" class="empty-state">
                    No pending fees.
                </td>
            </tr>
        `;

    $("#paymentsTable").innerHTML = payments.length
        ? payments.map(payment => `
            <tr>
                <td>
                    <div class="table-profile-cell">
                        <div class="table-avatar">${safe((payment.member_name || "M").charAt(0).toUpperCase())}</div>
                        <div>
                            <strong>${safe(payment.member_name || "Deleted Member")}</strong>
                            <span class="muted">ID: ${payment.member_id}</span>
                        </div>
                    </div>
                </td>

                <td>${safe(payment.plan)}</td>
                <td>${money(payment.amount)}</td>
                <td>${prettyDate(payment.payment_date)}</td>

                <td>
                    <span class="badge paid-badge">
                        Paid
                    </span>
                </td>
            </tr>
        `).join("")
        : `
            <tr>
                <td colspan="5" class="empty-state">
                    No payments recorded yet.
                </td>
            </tr>
        `;
}

// ------------------------------
// REMINDER MEMBER DROPDOWN
// ------------------------------

function fillReminderSelect() {
    const select = $("#reminderMember");

    if (!select) return;

    const previous = select.value;

    const candidates = members.filter(member => {
        return (
            member.status === "Expiring" ||
            member.status === "Expired"
        );
    });

    select.innerHTML = `
        <option value="">Select a member</option>
    ` + candidates.map(member => `
        <option value="${member.id}">
            ${safe(member.name)} — ${safe(member.status)}
        </option>
    `).join("");

    if (candidates.some(member => String(member.id) === previous)) {
        select.value = previous;
    }
}

// ------------------------------
// ADD / EDIT MEMBER MODAL
// ------------------------------

function openModal(member = null) {
    $("#memberForm").reset();

    $("#editMemberId").value = member ? member.id : "";

    $("#modalTitle").textContent = member
        ? "Edit member"
        : "Add new member";

    $("#saveMemberBtn").textContent = member
        ? "Update member"
        : "Save member";

    $("#memberName").value = member?.name || "";
    $("#memberPhone").value = member?.phone || "";
    $("#memberPlan").value = member?.plan || "Monthly";
    $("#memberAmount").value = member?.amount ?? "";

    const tzOffset = new Date().getTimezoneOffset() * 60000;
    const localToday = new Date(Date.now() - tzOffset).toISOString().slice(0, 10);
    $("#memberStart").value = member?.start_date || localToday;

    $("#memberPaid").value = member?.paid || "Pending";
    $("#memberModal").classList.add("show");
}

function closeModal() {
    $("#memberModal").classList.remove("show");
}

// ------------------------------
// SAVE MEMBER
// ------------------------------

async function saveMember(event) {
    event.preventDefault();

    const id = $("#editMemberId").value;

    const data = {
        name: $("#memberName").value.trim(),
        phone: $("#memberPhone").value.trim(),
        plan: $("#memberPlan").value,
        amount: Number($("#memberAmount").value),
        start_date: $("#memberStart").value,
        paid: $("#memberPaid").value
    };

    try {
        await api(
            id ? `/api/members/${id}` : "/api/members",
            {
                method: id ? "PUT" : "POST",
                body: JSON.stringify(data)
            }
        );

        closeModal();
        await loadData();

        showToast(
            id
                ? "Member updated successfully."
                : "Member added successfully."
        );

    } catch (error) {
        showToast(error.message, "error");
    }
}

// ------------------------------
// DELETE MEMBER
// ------------------------------

async function deleteMember(id) {
    const member = members.find(item => {
        return String(item.id) === String(id);
    });

    if (!member) return;

    const confirmed = confirm(
        `Delete ${member.name} and their payment history?`
    );

    if (!confirmed) return;

    try {
        await api(`/api/members/${id}`, {
            method: "DELETE"
        });

        await loadData();
        showToast("Member deleted successfully.");

    } catch (error) {
        showToast(error.message, "error");
    }
}

// ------------------------------
// RECORD PAYMENT
// ------------------------------

async function recordPayment(id) {
    const member = members.find(item => {
        return String(item.id) === String(id);
    });

    if (!member) return;

    const confirmed = confirm(
        `Confirm receipt of ${money(member.amount)} from ${member.name}?`
    );

    if (!confirmed) return;

    try {
        const result = await api("/api/payments", {
            method: "POST",
            body: JSON.stringify({
                member_id: Number(id)
            })
        });

        await loadData();
        showToast(
            `Payment recorded. New expiry: ${prettyDate(result.new_expiry)}.`
        );

    } catch (error) {
        showToast(error.message, "error");
    }
}

// ------------------------------
// EXPORT MEMBERS TO CSV
// ------------------------------

function exportCSV() {
    if (!members.length) {
        showToast("There are no members to export.", "error");
        return;
    }

    const rows = [
        [
            "ID",
            "Name",
            "Phone",
            "Plan",
            "Fee",
            "Start date",
            "Expiry date",
            "Membership status",
            "Payment status"
        ],

        ...members.map(member => [
            member.id,
            member.name,
            member.phone,
            member.plan,
            member.amount,
            member.start_date,
            member.expiry_date,
            member.status,
            member.paid
        ])
    ];

    const csv = rows.map(row => {
        return row.map(value => {
            return `"${String(value ?? "").replace(/"/g, '""')}"`;
        }).join(",");
    }).join("\r\n");

    const blob = new Blob(
        ["\uFEFF" + csv],
        { type: "text/csv;charset=utf-8" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "barbarik-fitness-members.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
    showToast("CSV exported successfully.");
}

// ------------------------------
// WHATSAPP REMINDER PREVIEW & REDIRECT
// ------------------------------

function buildReminderText(member) {
    const membershipMessage =
        member.status === "Expired"
            ? "expired"
            : "is expiring";

    return `Dear ${member.name},

This is a friendly reminder that your ${member.plan} gym membership ${membershipMessage} on ${prettyDate(member.expiry_date)}.

To continue enjoying uninterrupted access to all our facilities and services, please renew your membership (Fee: ${money(member.amount)}) at your earliest convenience.

For renewal assistance, kindly contact us or visit the gym.

Thank you for being a valued member of BARBARIK FITNESS! 💪`;
}

function previewReminder() {
    if (!$("#reminderSwitch")?.checked) {
        $("#reminderPreview").textContent =
            "Reminder preview is currently paused. Enable the switch above to preview messages.";
        return;
    }

    const member = members.find(item => {
        return String(item.id) === $("#reminderMember").value;
    });

    if (!member) {
        $("#reminderPreview").textContent =
            "Select an expiring or expired member first.";
        return;
    }

    $("#reminderPreview").textContent = buildReminderText(member);
}

function handleWhatsAppRedirect() {
    if (!$("#reminderSwitch")?.checked) {
        showToast("Enable the reminder switch first.", "error");
        return;
    }

    const memberId = $("#reminderMember").value;
    if (!memberId) {
        showToast("Please select a member first.", "error");
        return;
    }

    const member = members.find(item => String(item.id) === String(memberId));
    if (!member) {
        showToast("Member data not found.", "error");
        return;
    }

    const messageText = buildReminderText(member);
    $("#reminderPreview").textContent = messageText;

    let rawPhone = String(member.phone).replace(/\D/g, "");
    if (rawPhone.length === 10) {
        rawPhone = "91" + rawPhone;
    }

    if (rawPhone.length < 10) {
        showToast("Invalid phone number format.", "error");
        return;
    }

    const encodedText = encodeURIComponent(messageText);
    const whatsappUrl = `https://wa.me/${rawPhone}?text=${encodedText}`;

    showToast(`Opening WhatsApp for ${member.name}...`);
    window.open(whatsappUrl, "_blank");
}

// ------------------------------
// DAILY OWNER REPORT
// ------------------------------

function generateReport() {
    const count = status => {
        return members.filter(member => {
            return member.status === status;
        }).length;
    };

    const pending = members.filter(member => {
        return member.paid === "Pending";
    }).length;

    $("#reportOutput").textContent =
`BARBARIK FITNESS — DAILY OWNER REPORT

Date: ${new Date().toLocaleDateString("en-IN")}

Total members: ${members.length}
Active memberships: ${count("Active")}
Expiring within 2 days: ${count("Expiring")}
Expired memberships: ${count("Expired")}
Pending payments: ${pending}
Recorded revenue: ${money(dashboardData.revenue)}`;
}

// ------------------------------
// EVENT LISTENERS
// ------------------------------

document.addEventListener("DOMContentLoaded", () => {

    // Today's date
    $("#todayDate").textContent = new Date().toLocaleDateString(
        "en-IN",
        {
            weekday: "short",
            day: "2-digit",
            month: "short",
            year: "numeric"
        }
    );

    // Sidebar navigation
    $$(".nav-link").forEach(button => {
        button.addEventListener("click", () => {
            navigate(button.dataset.page);
        });
    });

    // Dashboard quick navigation
    $$("[data-goto]").forEach(button => {
        button.addEventListener("click", () => {
            navigate(button.dataset.goto);
        });
    });

    // Add member buttons
    [
        "topAddMember",
        "quickAddMember"
    ].forEach(id => {
        $("#" + id)?.addEventListener("click", () => {
            openModal();
        });
    });

    // Open payments page
    $("#quickPayments").addEventListener("click", () => {
        navigate("payments");
    });

    // Modal controls
    $("#closeModal").addEventListener("click", closeModal);
    $("#cancelModal").addEventListener("click", closeModal);
    $("#memberModal").addEventListener("click", event => {
        if (event.target.id === "memberModal") {
            closeModal();
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeModal();
        }
    });

    // Member form
    $("#memberForm").addEventListener("submit", saveMember);

    // Member search and filters
    $("#memberSearch").addEventListener("input", renderMembers);
    $("#statusFilter").addEventListener("change", renderMembers);
    $("#planFilter").addEventListener("change", renderMembers);

    // Export
    $("#exportMembers").addEventListener("click", exportCSV);

    // Automation buttons
    $("#previewReminder").addEventListener("click", previewReminder);
    $("#sendWhatsAppBtn").addEventListener("click", handleWhatsAppRedirect);
    $("#generateReport").addEventListener("click", generateReport);

    // Edit and delete buttons
    $("#membersTable").addEventListener("click", event => {
        const editButton = event.target.closest("[data-edit]");
        const deleteButton = event.target.closest("[data-delete]");

        if (editButton) {
            const member = members.find(item => {
                return String(item.id) === editButton.dataset.edit;
            });

            if (member) openModal(member);
        }

        if (deleteButton) {
            deleteMember(deleteButton.dataset.delete);
        }
    });

    // Record payment buttons
    $("#pendingMembersTable").addEventListener("click", event => {
        const payButton = event.target.closest("[data-pay]");

        if (payButton) {
            recordPayment(payButton.dataset.pay);
        }
    });

    // Reminder preview switch
    $("#reminderSwitch").addEventListener("change", event => {
        showToast(
            event.target.checked
                ? "Reminder preview enabled."
                : "Reminder preview paused."
        );
    });

    // Load the website data
    loadData();
});
