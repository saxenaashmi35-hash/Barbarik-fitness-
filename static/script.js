// =============================================
// BARBARIK FITNESS - FRONTEND JAVASCRIPT
// =============================================

const $ = (id) => document.getElementById(id);

let members = [];
let payments = [];
let dashboardData = {};


// ---------------------------------------------
// API CONNECTION
// ---------------------------------------------

async function api(url, options = {}) {
    const response = await fetch(url, {
        headers: {
            "Content-Type": "application/json"
        },
        ...options
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(result.error || "Something went wrong.");
    }

    return result;
}


// ---------------------------------------------
// HELPERS
// ---------------------------------------------

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        };

        return entities[character];
    });
}


function formatCurrency(amount) {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2
    }).format(Number(amount) || 0);
}


function formatDate(value) {
    if (!value) return "—";

    const parts = value.split("-");

    if (parts.length !== 3) return value;

    return `${parts[2]}/${parts[1]}/${parts[0]}`;
}


function todayISO() {
    const today = new Date();
    const offset = today.getTimezoneOffset();

    return new Date(today.getTime() - offset * 60000)
        .toISOString()
        .slice(0, 10);
}


function showToast(message, isError = false) {
    const toast = $("toast");

    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}


function getMemberStart(member) {
    return member.start_date || member.start || "";
}


function getMemberExpiry(member) {
    return member.expiry_date || member.expiry || "";
}


// ---------------------------------------------
// NAVIGATION
// ---------------------------------------------

function showPage(pageName) {
    document.querySelectorAll(".page").forEach((page) => {
        page.classList.remove("active");
    });

    document.querySelectorAll(".nav-link").forEach((button) => {
        button.classList.remove("active");
    });

    const page = $(`${pageName}Page`);

    if (!page) return;

    page.classList.add("active");

    const navButton = document.querySelector(
        `.nav-link[data-page="${pageName}"]`
    );

    if (navButton) {
        navButton.classList.add("active");
    }

    const headings = {
        dashboard: "Dashboard",
        members: "Members",
        payments: "Payments",
        automation: "Automation"
    };

    $("pageHeading").textContent = headings[pageName] || "Dashboard";

    if (pageName === "payments") {
        renderPayments();
        renderPendingMembers();
    }
}


document.querySelectorAll(".nav-link").forEach((button) => {
    button.addEventListener("click", () => {
        showPage(button.dataset.page);
    });
});


document.querySelectorAll("[data-goto]").forEach((button) => {
    button.addEventListener("click", () => {
        showPage(button.dataset.goto);
    });
});


// ---------------------------------------------
// LOAD ALL DATA FROM PYTHON
// ---------------------------------------------

async function loadData() {
    try {
        const [memberData, paymentData, summaryData] = await Promise.all([
            api("/api/members"),
            api("/api/payments"),
            api("/api/dashboard")
        ]);

        members = memberData;
        payments = paymentData;
        dashboardData = summaryData;

        renderDashboard();
        renderMembers();
        renderPayments();
        renderPendingMembers();
        updateReminderPreview();

    } catch (error) {
        showToast(error.message, true);
    }
}


// ---------------------------------------------
// DASHBOARD
// ---------------------------------------------

function renderDashboard() {
    const total = Number(dashboardData.total_members || 0);
    const active = Number(dashboardData.active_members || 0);
    const expiring = Number(dashboardData.expiring_members || 0);
    const expired = Number(dashboardData.expired_members || 0);

    $("totalMembers").textContent = total;
    $("activeMembers").textContent = active;
    $("expiringMembers").textContent = expiring;
    $("totalRevenue").textContent = formatCurrency(
        dashboardData.revenue
    );

    $("activeOverview").textContent = active;
    $("expiringOverview").textContent = expiring;
    $("expiredOverview").textContent = expired;

    const divisor = total || 1;

    $("activeBar").style.width = `${active / divisor * 100}%`;
    $("expiringBar").style.width = `${expiring / divisor * 100}%`;
    $("expiredBar").style.width = `${expired / divisor * 100}%`;

    $("membersTotal").textContent = total;
    $("membersActive").textContent = active;
    $("membersExpired").textContent = expired;

    $("paymentRevenue").textContent = formatCurrency(
        dashboardData.revenue
    );

    $("transactionCount").textContent =
        dashboardData.transactions || 0;

    // This is the main pending-fees count.
    $("pendingCount").textContent =
        dashboardData.pending_payments || 0;

    renderRecentMembers();
}


// ---------------------------------------------
// RECENT MEMBERS
// ---------------------------------------------

function renderRecentMembers() {
    const recent = members.slice(0, 5);

    if (recent.length === 0) {
        $("recentMembers").innerHTML = `
            <tr>
                <td colspan="5" class="empty-state">
                    No members added yet.
                </td>
            </tr>
        `;
        return;
    }

    $("recentMembers").innerHTML = recent.map((member) => `
        <tr>
            <td>
                <span class="member-name">${escapeHTML(member.name)}</span>
                <span class="member-sub">BF-${member.id}</span>
            </td>

            <td>${escapeHTML(member.plan)}</td>

            <td>${formatDate(getMemberStart(member))}</td>

            <td>
                <span class="status ${escapeHTML(member.status)}">
                    ${escapeHTML(member.status)}
                </span>
            </td>

            <td>
                <span class="payment-badge ${escapeHTML(member.paid)}">
                    ${escapeHTML(member.paid)}
                </span>
            </td>
        </tr>
    `).join("");
}


// ---------------------------------------------
// MEMBERS TABLE
// ---------------------------------------------

function renderMembers() {
    const search = $("memberSearch").value.trim().toLowerCase();
    const status = $("statusFilter").value;
    const plan = $("planFilter").value;

    const filtered = members.filter((member) => {
        const matchesSearch =
            String(member.name).toLowerCase().includes(search) ||
            String(member.phone).toLowerCase().includes(search) ||
            String(member.id).includes(search);

        const matchesStatus =
            status === "All" || member.status === status;

        const matchesPlan =
            plan === "All" || member.plan === plan;

        return matchesSearch && matchesStatus && matchesPlan;
    });

    $("memberCountLabel").textContent =
        `${filtered.length} of ${members.length} members`;

    if (filtered.length === 0) {
        $("membersTable").innerHTML = `
            <tr>
                <td colspan="8" class="empty-state">
                    No matching members found.
                </td>
            </tr>
        `;
        return;
    }

    $("membersTable").innerHTML = filtered.map((member) => `
        <tr>
            <td>
                <span class="member-name">${escapeHTML(member.name)}</span>
                <span class="member-sub">BF-${member.id}</span>
            </td>

            <td>${escapeHTML(member.phone)}</td>

            <td>${escapeHTML(member.plan)}</td>

            <td>${formatCurrency(member.amount)}</td>

            <td>${formatDate(getMemberExpiry(member))}</td>

            <td>
                <span class="status ${escapeHTML(member.status)}">
                    ${escapeHTML(member.status)}
                </span>
            </td>

            <td>
                <span class="payment-badge ${escapeHTML(member.paid)}">
                    ${escapeHTML(member.paid)}
                </span>
            </td>

            <td>
                <div class="action-group">
                    <button
                        class="table-action"
                        data-action="edit"
                        data-id="${member.id}">
                        Edit
                    </button>

                    <button
                        class="table-action"
                        data-action="payment"
                        data-id="${member.id}">
                        Pay
                    </button>

                    <button
                        class="table-action delete"
                        data-action="delete"
                        data-id="${member.id}">
                        Delete
                    </button>
                </div>
            </td>
        </tr>
    `).join("");
}


// ---------------------------------------------
// SEARCH AND FILTERS
// ---------------------------------------------

$("memberSearch").addEventListener("input", renderMembers);
$("statusFilter").addEventListener("change", renderMembers);
$("planFilter").addEventListener("change", renderMembers);


// ---------------------------------------------
// OPEN ADD MEMBER MODAL
// ---------------------------------------------

function openMemberModal(member = null) {
    $("memberForm").reset();

    $("editMemberId").value = "";
    $("memberStart").value = todayISO();

    // Important: new members default to Pending.
    $("memberPaid").value = "Pending";

    if (member) {
        $("modalTitle").textContent = "Edit member";
        $("saveMemberBtn").textContent = "Update member";

        $("editMemberId").value = member.id;
        $("memberName").value = member.name;
        $("memberPhone").value = member.phone;
        $("memberPlan").value = member.plan;
        $("memberAmount").value = member.amount;
        $("memberStart").value = getMemberStart(member);
        $("memberPaid").value = member.paid;

    } else {
        $("modalTitle").textContent = "Add new member";
        $("saveMemberBtn").textContent = "Save member";
    }

    $("memberModal").classList.add("show");
}


function closeMemberModal() {
    $("memberModal").classList.remove("show");
}


$("topAddMember").addEventListener("click", () => openMemberModal());
$("membersAddBtn").addEventListener("click", () => openMemberModal());
$("quickAddMember").addEventListener("click", () => openMemberModal());

$("closeModal").addEventListener("click", closeMemberModal);
$("cancelModal").addEventListener("click", closeMemberModal);

$("memberModal").addEventListener("click", (event) => {
    if (event.target === $("memberModal")) {
        closeMemberModal();
    }
});


// ---------------------------------------------
// SAVE OR UPDATE MEMBER
// ---------------------------------------------

$("memberForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const memberId = $("editMemberId").value;

    const memberData = {
        name: $("memberName").value.trim(),
        phone: $("memberPhone").value.trim(),
        plan: $("memberPlan").value,
        amount: Number($("memberAmount").value),
        start_date: $("memberStart").value,
        paid: $("memberPaid").value
    };

    if (!memberData.name || !memberData.phone || !memberData.start_date) {
        showToast("Please fill in all required fields.", true);
        return;
    }

    if (!Number.isFinite(memberData.amount) || memberData.amount < 0) {
        showToast("Enter a valid membership fee.", true);
        return;
    }

    try {
        if (memberId) {
            await api(`/api/members/${memberId}`, {
                method: "PUT",
                body: JSON.stringify(memberData)
            });

            showToast("Member updated successfully.");

        } else {
            await api("/api/members", {
                method: "POST",
                body: JSON.stringify(memberData)
            });

            showToast("Member added successfully.");
        }

        closeMemberModal();
        await loadData();

    } catch (error) {
        showToast(error.message, true);
    }
});


// ---------------------------------------------
// MEMBER TABLE BUTTON ACTIONS
// ---------------------------------------------

$("membersTable").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");

    if (!button) return;

    const memberId = Number(button.dataset.id);
    const action = button.dataset.action;

    const member = members.find((item) => item.id === memberId);

    if (!member) {
        showToast("Member not found.", true);
        return;
    }

    if (action === "edit") {
        openMemberModal(member);
    }

    if (action === "delete") {
        await deleteMember(memberId);
    }

    if (action === "payment") {
        await recordPayment(memberId);
    }
});


// ---------------------------------------------
// DELETE MEMBER
// ---------------------------------------------

async function deleteMember(memberId) {
    const confirmed = confirm(
        "Are you sure you want to delete this member and their payment history?"
    );

    if (!confirmed) return;

    try {
        await api(`/api/members/${memberId}`, {
            method: "DELETE"
        });

        showToast("Member deleted successfully.");
        await loadData();

    } catch (error) {
        showToast(error.message, true);
    }
}


// ---------------------------------------------
// RECORD PAYMENT AND RENEW MEMBERSHIP
// ---------------------------------------------

async function recordPayment(memberId) {
    const member = members.find((item) => item.id === memberId);

    if (!member) return;

    const confirmed = confirm(
        `Record a payment of ${formatCurrency(member.amount)} for ${member.name} and renew their membership?`
    );

    if (!confirmed) return;

    try {
        await api("/api/payments", {
            method: "POST",
            body: JSON.stringify({
                member_id: memberId
            })
        });

        showToast("Payment recorded and membership renewed.");
        await loadData();

    } catch (error) {
        showToast(error.message, true);
    }
}


// ---------------------------------------------
// PENDING FEES LIST
// ---------------------------------------------

function renderPendingMembers() {
    const pendingMembers = members.filter(
        (member) => member.paid === "Pending"
    );

    $("pendingListCount").textContent =
        `${pendingMembers.length} pending`;

    // The count card and the list use the same filtered data.
    $("pendingCount").textContent = pendingMembers.length;

    if (pendingMembers.length === 0) {
        $("pendingMembersTable").innerHTML = `
            <tr>
                <td colspan="6" class="empty-state">
                    Great! There are no pending fees.
                </td>
            </tr>
        `;
        return;
    }

    $("pendingMembersTable").innerHTML = pendingMembers.map((member) => `
        <tr>
            <td>
                <span class="member-name">${escapeHTML(member.name)}</span>
                <span class="member-sub">BF-${member.id}</span>
            </td>

            <td>${escapeHTML(member.phone)}</td>

            <td>${escapeHTML(member.plan)}</td>

            <td>${formatCurrency(member.amount)}</td>

            <td>${formatDate(getMemberStart(member))}</td>

            <td>
                <button
                    class="table-action"
                    data-pending-paid="${member.id}">
                    Mark as Paid
                </button>
            </td>
        </tr>
    `).join("");
}


// Mark a pending member as paid without renewing their membership.
$("pendingMembersTable").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-pending-paid]");

    if (!button) return;

    const memberId = Number(button.dataset.pendingPaid);
    const member = members.find((item) => item.id === memberId);

    if (!member) return;

    const confirmed = confirm(
        `Confirm that you have received ${formatCurrency(member.amount)} from ${member.name}?`
    );

    if (!confirmed) return;

    try {
        await api(`/api/members/${memberId}`, {
            method: "PUT",
            body: JSON.stringify({
                name: member.name,
                phone: member.phone,
                plan: member.plan,
                amount: member.amount,
                start_date: getMemberStart(member),
                paid: "Paid"
            })
        });

        showToast("Fee marked as paid. Payment history updated.");
        await loadData();

    } catch (error) {
        showToast(error.message, true);
    }
});


// ---------------------------------------------
// PAYMENTS PAGE
// ---------------------------------------------

function renderPayments() {
    $("paymentRevenue").textContent = formatCurrency(
        dashboardData.revenue || 0
    );

    $("transactionCount").textContent =
        dashboardData.transactions || 0;

    if (payments.length === 0) {
        $("paymentsTable").innerHTML = `
            <tr>
                <td colspan="5" class="empty-state">
                    No payments recorded yet.
                </td>
            </tr>
        `;
        return;
    }

    $("paymentsTable").innerHTML = payments.map((payment) => `
        <tr>
            <td>
                <span class="member-name">${escapeHTML(payment.member_name)}</span>
                <span class="member-sub">BF-${payment.member_id}</span>
            </td>

            <td>${escapeHTML(payment.plan)}</td>

            <td>${formatCurrency(payment.amount)}</td>

            <td>${formatDate(payment.payment_date)}</td>

            <td>
                <span class="payment-badge Paid">Paid</span>
            </td>
        </tr>
    `).join("");
}


$("quickPayments").addEventListener("click", () => {
    showPage("payments");
});


// ---------------------------------------------
// EXPORT MEMBERS AS CSV
// ---------------------------------------------

function csvSafe(value) {
    let text = String(value ?? "");

    // Prevent spreadsheet formula injection.
    if (/^[\s]*[=+\-@]/.test(text)) {
        text = "'" + text;
    }

    return `"${text.replace(/"/g, '""')}"`;
}


function exportCSV() {
    const headers = [
        "Member ID",
        "Name",
        "Phone",
        "Plan",
        "Amount",
        "Start Date",
        "Expiry Date",
        "Membership Status",
        "Payment Status"
    ];

    const rows = members.map((member) => [
        member.id,
        member.name,
        member.phone,
        member.plan,
        member.amount,
        getMemberStart(member),
        getMemberExpiry(member),
        member.status,
        member.paid
    ]);

    const csvContent = [
        headers.map(csvSafe).join(","),
        ...rows.map((row) => row.map(csvSafe).join(","))
    ].join("\n");

    const blob = new Blob(
        ["\uFEFF" + csvContent],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "barbarik-fitness-members.csv";
    link.click();

    URL.revokeObjectURL(url);

    showToast("Member CSV exported.");
}


$("exportMembers").addEventListener("click", exportCSV);


// ---------------------------------------------
// REMINDER PREVIEW
// ---------------------------------------------

function updateReminderPreview() {
    const expiringMember = members.find(
        (member) => member.status === "Expiring"
    );

    if (!expiringMember) {
        $("reminderPreview").textContent =
            "No expiring memberships at the moment.";
        return;
    }

    $("reminderPreview").textContent =
        `Hello ${expiringMember.name},\n\n` +
        `Your Barbarik Fitness membership is expiring on ` +
        `${formatDate(getMemberExpiry(expiringMember))}.\n\n` +
        `Please renew your membership to continue training with us.\n\n` +
        `— Barbarik Fitness`;
}


// ---------------------------------------------
// DAILY REPORT
// ---------------------------------------------

function generateReport() {
    const pending = members.filter(
        (member) => member.paid === "Pending"
    ).length;

    const active = members.filter(
        (member) => member.status === "Active"
    ).length;

    const expiring = members.filter(
        (member) => member.status === "Expiring"
    ).length;

    const expired = members.filter(
        (member) => member.status === "Expired"
    ).length;

    const report = [
        "BARBARIK FITNESS - DAILY REPORT",
        "--------------------------------",
        `Date: ${formatDate(todayISO())}`,
        "",
        `Total members: ${members.length}`,
        `Active memberships: ${active}`,
        `Expiring memberships: ${expiring}`,
        `Expired memberships: ${expired}`,
        "",
        `Pending fee members: ${pending}`,
        `Total recorded revenue: ${formatCurrency(dashboardData.revenue)}`,
        `Total transactions: ${dashboardData.transactions || 0}`,
        "",
        "Report generated successfully."
    ].join("\n");

    $("reportOutput").textContent = report;

    showToast("Report generated successfully.");
}


$("generateReport").addEventListener("click", generateReport);


// ---------------------------------------------
// AUTOMATION SWITCH
// ---------------------------------------------

$("reminderSwitch").addEventListener("change", (event) => {
    if (event.target.checked) {
        showToast("Reminder preview enabled (prototype only).");
    } else {
        showToast("Reminder preview disabled.");
    }
});


// ---------------------------------------------
// INITIAL PAGE SETUP
// ---------------------------------------------

$("todayDate").textContent = new Date().toLocaleDateString(
    "en-IN",
    {
        day: "numeric",
        month: "short",
        year: "numeric"
    }
);

$("memberStart").value = todayISO();

loadData();