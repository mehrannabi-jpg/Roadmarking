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
  close: "بستن فعالیت",
  edit: "ویرایش فعالیت"
};
const contractTaskStatuses = {open: "در حال پیگیری", review: "منتظر بررسی مدیر", closed: "بسته‌شده"};

async function contractTaskRequest(path = "", payload, method = payload ? "POST" : "GET") {
  const response = await fetch(API_BASE + "/api/contract-tasks" + path, {
    method,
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

function contractTaskForm(people, task) {
  const form = mEl("form");
  form.innerHTML = `
    <div class="grid four">
      <label>ناظر مسئول<select name="assignee_id" required></select></label>
      <label>شماره قرارداد<input name="contract_number" maxlength="120" required></label>
      <label>منطقه<input name="region"  maxlength="120" required></label>
      <label>نوع فعالیت<select name="kind"></select></label>
      <label hidden>مرحله صورت‌وضعیت<select name="statement_stage">
        <option value="numbered">شماره‌دار</option><option value="final">قطعی</option>
      </select></label>
      <label hidden>شماره صورت‌وضعیت<input name="statement_number" type="number" min="1" max="999999"></label>
    </div>

    <label>شرح فعالیت<textarea name="description" rows="2" maxlength="2000" required></textarea></label>
    <button class="button primary" type="submit">ارجاع به ناظر</button>`;
  const {assignee_id: assignee, kind, statement_stage: stage, statement_number: number} = form.elements;
  assignee.add(new Option("انتخاب ناظر", ""));
  people.filter(person => person.role === "supervisor")
    .forEach(person => assignee.add(new Option(person.name, person.id)));
  Object.entries(contractTaskKinds).forEach(([value, name]) => kind.add(new Option(name, value)));
  if (!task) {
    const regions = mEl("datalist");
    regions.id = "contract-task-regions";
    Object.keys(centralRegionProjects).forEach(region => regions.append(new Option(region, region)));
    form.elements.region.setAttribute("list", regions.id);
    form.append(regions);
  }
  const updateStatementFields = () => {
    stage.closest("label").hidden = kind.value !== "statement";
    number.required = kind.value === "statement" && stage.value === "numbered";
    number.closest("label").hidden = !number.required;
  };
  kind.onchange = stage.onchange = updateStatementFields;
  if (task) {
    assignee.replaceChildren(new Option(task.assignee_name, task.assignee_id));
    assignee.disabled = true;
    form.elements.contract_number.value = task.contract_number;
    form.elements.region.value = task.region;
    form.elements.description.value = task.description;
    kind.value = task.kind;
    stage.value = task.final_statement ? "final" : "numbered";
    number.value = task.statement_number ?? "";
    form.querySelector("button").textContent = "ذخیره ویرایش";
  }
  updateStatementFields();
  return form;
}

function contractTaskPayload(form) {
  const {statement_stage: stage, statement_number: number, ...payload} = Object.fromEntries(new FormData(form));
  payload.assignee_id = Number(form.elements.assignee_id.value);
  payload.final_statement = payload.kind === "statement" && stage === "final";
  payload.statement_number = payload.kind === "statement" && !payload.final_statement ? Number(number) : null;
  return payload;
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
  if (admin && task.status !== "closed") {
    const edit = mEl("details", "contract-task-editor");
    const editForm = contractTaskForm([], task);
    editForm.onsubmit = event => {
      event.preventDefault();
      save(editForm, "/" + task.id, {...contractTaskPayload(editForm), revision: task.revision}, task.id, "PUT");
    };
    edit.append(mEl("summary", "", "ویرایش فعالیت"), editForm);
    card.append(edit);
  }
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

async function renderContractTasks(panel, admin) {
  const view = mEl("div");
  const message = mEl("p", "hint", "در حال دریافت فعالیت‌ها…");
  message.setAttribute("role", "status");
  const refresh = mButton("تازه‌سازی فهرست", () => renderContractTasks(panel, admin));
  view.append(mEl("h2", "", admin ? "ارجاع و پیگیری قراردادها" : "پیگیری فعالیت‌های من"), refresh, message);
  panel.replaceChildren(view);
  let listVersion = 0;
  let showTasks;
  async function reloadTasks(openedTask) {
    const version = ++listVersion;
    const items = await contractTaskRequest();
    if (view.isConnected && version === listVersion) showTasks(items, openedTask);
  }
  async function save(form, path, payload, taskId, method = "POST") {
    const buttons = [...form.querySelectorAll("button")];
    buttons.forEach(button => { button.disabled = true; });
    const feedback = mEl("p", "hint", "در حال ثبت…");
    feedback.setAttribute("role", "status");
    form.querySelector("[role=status]")?.remove();
    form.append(feedback);
    try {
      const saved = await contractTaskRequest(path, payload, method);
      if (!view.isConnected) return;
      feedback.remove();
      if (!path) {
        form.reset();
        form.elements.kind.onchange();
      } else if (method === "POST") {
        form.reset();
      } else {
        form.closest(".contract-task-editor").open = false;
      }
      message.textContent = "ثبت شد.";
      try {
        await reloadTasks(taskId ?? saved?.id);
      } catch {
        message.textContent = "ثبت شد. دریافت فهرست به‌روز در تلاش بعدی انجام می‌شود.";
      }
    } catch (error) {
      feedback.textContent = error.message || "ثبت انجام نشد.";
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  }
  try {
    const [tasks, people] = await Promise.all([contractTaskRequest(), admin ? loadReportPeople() : []]);
    if (!view.isConnected) return;
    message.textContent = "";
    if (admin) {
      const form = contractTaskForm(people || []);
      form.onsubmit = event => {
        event.preventDefault();
        save(form, "", contractTaskPayload(form));
      };
      view.append(form);
    }
    const empty = mEl("p", "hint", "هنوز فعالیتی برای قراردادها ثبت نشده است.");
    const tree = mEl("section", "contract-task-tree");
    const groups = new Map();
    view.append(empty, tree);
    showTasks = (items, openedTask) => {
      const byContract = new Map();
      for (const task of items) {
        if (!byContract.has(task.contract_number)) byContract.set(task.contract_number, []);
        byContract.get(task.contract_number).push(task);
      }
      empty.hidden = items.length > 0;
      const existing = new Map([...tree.querySelectorAll("details[data-task-id]")]
        .map(card => [Number(card.dataset.taskId), card]));
      for (const [number, tasks] of byContract) {
        let group = groups.get(number);
        if (!group) {
          group = mEl("details", "contract-task-group");
          group.append(mEl("summary", "", "قرارداد " + number), mEl("div", "contract-task-children"));
          groups.set(number, group);
          tree.append(group);
        }
        let previous = null;
        const children = group.lastElementChild;
        for (const task of tasks) {
          const old = existing.get(task.id);
          existing.delete(task.id);
          let card = old;
          if (!old || Number(old.dataset.revision) !== task.revision) {
            card = contractTaskCard(task, admin, save);
            card.open = old?.open ?? false;
            const draft = old?.querySelector("textarea[name=note]");
            const input = card.querySelector("textarea[name=note]");
            if (draft && input) input.value = draft.value;
            old?.remove();
          }
          if (task.id === openedTask) group.open = card.open = true;
          if (previous ? previous.nextElementSibling !== card : children.firstElementChild !== card) {
            if (previous) previous.after(card);
            else children.prepend(card);
          }
          previous = card;
        }
      }
      for (const card of existing.values()) card.remove();
      for (const [number, group] of groups) {
        if (!byContract.has(number)) {
          group.remove();
          groups.delete(number);
        }
      }
    };
    showTasks(tasks);
    {
      const liveStatus = mEl("p", "hint");
      liveStatus.setAttribute("role", "status");
      message.after(liveStatus);
      async function refreshLive() {
        if (!view.isConnected) return;
        try {
          await reloadTasks();
          if (!view.isConnected) return;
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
