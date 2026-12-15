const contractTaskKinds = {
  minutes: "پیگیری صورت‌جلسه",
  work_order: "پیگیری دستور کار",
  provisional: "تحویل موقت",
  statement: "صورت‌وضعیت",
  satisfaction: "رضایت‌نامه",
  guarantee: "آزادسازی ضمانت‌نامه",
  other: "سایر فعالیت‌ها"
};
const contractTaskActions = {
  progress: "ثبت پیگیری",
  submit: "ارسال نتیجه به مدیر",
  return: "برگشت به ناظر",
  close: "بستن فعالیت"
};
const contractTaskStatuses = {open: "در حال پیگیری", review: "منتظر بررسی مدیر", closed: "بسته‌شده"};

async function contractTaskRequest(path = "", payload) {
  const response = await fetch(API_BASE + "/api/contract-tasks" + path, {
    method: payload ? "POST" : "GET",
    cache: "no-store",
    headers: authHeaders(payload ? {"Content-Type": "application/json"} : {}),
    body: payload ? JSON.stringify(payload) : undefined
  });
  if (response.status === 401) {
    logout();
    throw Error("نشست پایان یافته است. دوباره وارد شوید.");
  }
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) throw Error(apiSaveError(data));
  return data;
}

function contractTaskCreateForm(people) {
  const form = mEl("form");
  form.innerHTML = `
    <div class="grid four">
      <label>ناظر مسئول<select name="assignee_id" required></select></label>
      <label>شماره قرارداد<input name="contract_number" maxlength="120" required></label>
      <label>منطقه<input name="region" list="contract-task-regions" maxlength="120" required></label>
      <label>نوع فعالیت<select name="kind"></select></label>
      <label hidden>مرحله صورت‌وضعیت<select name="statement_stage">
        <option value="numbered">شماره‌دار</option><option value="final">قطعی</option>
      </select></label>
      <label hidden>شماره صورت‌وضعیت<input name="statement_number" type="number" min="1" max="999999"></label>
    </div>
    <datalist id="contract-task-regions"></datalist>
    <label>شرح فعالیت<textarea name="description" rows="2" maxlength="2000" required></textarea></label>
    <button class="button primary" type="submit">ارجاع به ناظر</button>`;
  const {assignee_id: assignee, kind, statement_stage: stage, statement_number: number} = form.elements;
  assignee.add(new Option("انتخاب ناظر", ""));
  people.filter(person => person.role === "supervisor")
    .forEach(person => assignee.add(new Option(person.name, person.id)));
  Object.entries(contractTaskKinds).forEach(([value, name]) => kind.add(new Option(name, value)));
  const regions = form.querySelector("datalist");
  Object.keys(centralRegionProjects).forEach(region => regions.append(new Option(region, region)));
  const updateStatementFields = () => {
    stage.closest("label").hidden = kind.value !== "statement";
    number.required = kind.value === "statement" && stage.value === "numbered";
    number.closest("label").hidden = !number.required;
  };
  kind.onchange = stage.onchange = updateStatementFields;
  updateStatementFields();
  return form;
}

function contractTaskCard(task, admin, save) {
  const card = mEl("details", "panel");
  let title = contractTaskKinds[task.kind];
  if (task.kind === "statement") title += task.final_statement ? " قطعی" : " " + fa(task.statement_number);
  card.dataset.taskId = task.id;
  card.dataset.revision = task.revision;
  card.append(mEl("summary", "", [title, task.contract_number, task.region, contractTaskStatuses[task.status]].join(" | ")));
  if (admin) card.append(mEl("p", "", "ناظر مسئول " + task.assignee_name));
  const description = mEl("p", "", task.description);
  description.style.whiteSpace = "pre-wrap";
  card.append(description, mEl("h3", "", "سوابق پیگیری"));
  if (!task.history.length) card.append(mEl("p", "hint", "هنوز پیگیری ثبت نشده است."));
  for (const entry of task.history) {
    const timestamp = new Date(entry.at).toLocaleString("fa-IR", {dateStyle: "short", timeStyle: "short"});
    const note = mEl("p", "", entry.note);
    note.style.whiteSpace = "pre-wrap";
    card.append(mEl("strong", "", [contractTaskActions[entry.action], entry.author, timestamp].join(" | ")), note);
  }
  const actions = admin
    ? (task.status === "review" ? ["return", "close"] : [])
    : (task.status === "open" ? ["progress", "submit"] : []);
  if (!actions.length) return card;
  const form = mEl("form");
  form.innerHTML = '<label>شرح وضعیت و اقدام انجام‌شده<textarea name="note" rows="3" maxlength="2000" required></textarea></label>';
  for (const action of actions) {
    const button = mEl("button", "button " + (action === "progress" || action === "return" ? "secondary" : "primary"), contractTaskActions[action]);
    button.type = "submit";
    button.value = action;
    form.append(button);
  }
  form.onsubmit = event => {
    event.preventDefault();
    save(form, "/" + task.id + "/updates", {
      action: event.submitter?.value || actions[0],
      revision: task.revision,
      note: form.elements.note.value
    }, task.id);
  };
  card.append(form);
  return card;
}

async function renderContractTasks(panel, admin, {notice = "", openedTask = null} = {}) {
  const view = mEl("div");
  const message = mEl("p", "hint", notice || "در حال دریافت فعالیت‌ها…");
  message.setAttribute("role", "status");
  const refresh = mButton("تازه‌سازی فهرست", () => renderContractTasks(panel, admin));
  view.append(mEl("h2", "", admin ? "ارجاع و پیگیری قراردادها" : "پیگیری فعالیت‌های من"), refresh, message);
  panel.replaceChildren(view);
  async function save(form, path, payload, taskId) {
    const buttons = [...form.querySelectorAll("button")];
    buttons.forEach(button => { button.disabled = true; });
    const feedback = mEl("p", "hint", "در حال ثبت…");
    feedback.setAttribute("role", "status");
    form.querySelector("[role=status]")?.remove();
    form.append(feedback);
    try {
      await contractTaskRequest(path, payload);
      if (view.isConnected) await renderContractTasks(panel, admin, {notice: "ثبت شد.", openedTask: taskId});
    } catch (error) {
      feedback.textContent = error.message || "ثبت انجام نشد.";
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  }
  try {
    const [tasks, people] = await Promise.all([contractTaskRequest(), admin ? loadReportPeople() : []]);
    if (!view.isConnected) return;
    message.textContent = notice;
    if (admin) {
      const form = contractTaskCreateForm(people || []);
      form.onsubmit = event => {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(form));
        const {statement_stage: stage, statement_number: number, ...payload} = fields;
        payload.assignee_id = Number(payload.assignee_id);
        payload.final_statement = payload.kind === "statement" && stage === "final";
        payload.statement_number = payload.kind === "statement" && !payload.final_statement ? Number(number) : null;
        save(form, "", payload);
      };
      view.append(form);
    }
    const groups = new Map(Object.entries(contractTaskStatuses).map(([status, label]) => {
      const group = mEl("section");
      group.append(mEl("h3", "", label), mEl("p", "hint", "فعالیتی در این وضعیت وجود ندارد."));
      view.append(group);
      return [status, group];
    }));
    function showTasks(items) {
      const existing = new Map([...view.querySelectorAll("details[data-task-id]")]
        .map(card => [Number(card.dataset.taskId), card]));
      for (const [status, group] of groups) {
        const matching = items.filter(task => task.status === status);
        group.querySelector(".hint").hidden = matching.length > 0;
        let previous = group.children[1];
        for (const task of matching) {
          const old = existing.get(task.id);
          existing.delete(task.id);
          let card = old;
          if (!old || Number(old.dataset.revision) !== task.revision) {
            card = contractTaskCard(task, admin, save);
            card.open = old?.open ?? (openedTask === task.id);
            const draft = old?.querySelector("textarea");
            const input = card.querySelector("textarea");
            if (draft && input) input.value = draft.value;
            old?.remove();
          }
          if (previous.nextElementSibling !== card) previous.after(card);
          previous = card;
        }
      }
      for (const card of existing.values()) card.remove();
    }
    showTasks(tasks);
    if (admin) {
      const liveStatus = mEl("p", "hint");
      liveStatus.setAttribute("role", "status");
      message.after(liveStatus);
      async function refreshLive() {
        if (!view.isConnected) return;
        try {
          const latest = await contractTaskRequest();
          if (!view.isConnected) return;
          showTasks(latest);
          liveStatus.textContent = "";
        } catch {
          if (!view.isConnected) return;
          liveStatus.textContent = "به‌روزرسانی خودکار موقتاً قطع شده است. دوباره تلاش می‌شود.";
        }
        setTimeout(refreshLive, 3000);
      }
      setTimeout(refreshLive, 3000);
    }
  } catch (error) {
    message.textContent = error.message || "دریافت فعالیت‌ها انجام نشد.";
  }
}
