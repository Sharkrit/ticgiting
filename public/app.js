const $ = (s) => document.querySelector(s);
const cfg = await (await fetch("/api/form-config")).json();
const b = cfg.branding;
document.title = b.name;
$("#brand").textContent = b.name;
if (b.logo) $("#logo").src = b.logo;
document.documentElement.style.setProperty("--primary", b.primaryColor);
$("#privacy").textContent = b.privacyNotice;
$("#disclaimer-text").textContent = b.disclaimer.text;

// Build fields with DOM APIs only (no innerHTML) so config text cannot inject markup.
for (const f of cfg.fields) {
  const wrap = document.createElement("div");
  wrap.className = "field";
  const label = document.createElement("label");
  label.htmlFor = f.id;
  label.textContent = f.label + (f.required ? " *" : "");
  let input;
  if (f.type === "select") {
    input = document.createElement("select");
    input.append(new Option("Choose…", ""), ...f.options.map((o) => new Option(o, o)));
  } else if (f.type === "markdown") {
    input = document.createElement("textarea");
  } else {
    input = document.createElement("input");
    input.type = { email: "email", file: "file", boolean: "checkbox" }[f.type] ?? "text";
    if (f.type === "file") { input.multiple = true; input.accept = cfg.attachments.types.join(","); }
  }
  input.id = input.name = f.id;
  if (f.required) input.required = true;
  if (f.maxLength) input.maxLength = f.maxLength;
  const err = document.createElement("span");
  err.className = "error";
  err.id = `${f.id}-error`;
  wrap.append(label, input);
  if (f.help) { const h = document.createElement("span"); h.className = "help"; h.textContent = f.help; wrap.append(h); }
  wrap.append(err);
  $("#fields").append(wrap);
}

const idemKey = crypto.randomUUID().replaceAll("-", "");

async function uploadFiles(files) {
  let submissionToken;
  const ids = [];
  for (const file of files) {
    const init = await (await fetch("/api/attachments/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: file.type, size: file.size, submissionToken }) })).json();
    if (init.error) throw new Error(`Attachment rejected: ${init.error.code}`);
    submissionToken = init.submissionToken;
    const up = await fetch(init.uploadUrl, { method: "PUT", headers: { "x-upload-token": init.uploadToken }, body: file });
    if (!up.ok) throw new Error(`Upload failed: ${(await up.json()).error.code}`);
    const done = await fetch("/api/attachments/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ attachmentId: init.attachmentId, uploadToken: init.uploadToken }) });
    if (!done.ok) throw new Error("Upload verification failed");
    ids.push(init.attachmentId);
  }
  return { submissionToken, ids };
}

$("#form").addEventListener("submit", async (e) => {
  e.preventDefault();
  document.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
  const status = $("#status");
  const btn = $("#submit");
  const fileField = cfg.fields.find((f) => f.type === "file");
  const files = fileField ? [...$(`#${fileField.id}`).files] : [];
  if (files.length > cfg.attachments.maxFiles) { status.textContent = `Attach at most ${cfg.attachments.maxFiles} files.`; return; }
  btn.disabled = true;
  status.textContent = "Submitting…";
  try {
    const { submissionToken, ids } = files.length ? await uploadFiles(files) : { ids: [] };
    const fields = {};
    for (const f of cfg.fields) if (f.type !== "file") fields[f.id] = f.type === "boolean" ? $(`#${f.id}`).checked : $(`#${f.id}`).value;
    const turnstileToken = document.querySelector("[name=cf-turnstile-response]")?.value;
    const res = await fetch("/api/tickets", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": idemKey },
      body: JSON.stringify({ fields, submissionToken, attachmentIds: ids, disclaimerAccepted: $("#disclaimer").checked, turnstileToken }),
    });
    const data = await res.json();
    if (data.error) {
      if (data.error.details) for (const [k, v] of Object.entries(data.error.details)) { const el = $(`#${k}-error`); if (el) el.textContent = v; }
      throw new Error(data.error.code === "validation_failed" ? "Please fix the highlighted fields." : `Could not submit (${data.error.code}).`);
    }
    $("#form").replaceChildren(Object.assign(document.createElement("p"), { textContent: `Thanks! Your reference is #${data.issue}. A confirmation email is on its way.` }));
  } catch (err) {
    status.textContent = err.message;
    btn.disabled = false;
  }
});
