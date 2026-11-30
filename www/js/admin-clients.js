// Admin: the client companies Sanidrain works for, each with its own logo,
// report look, sections, extra fields, email addresses and terms.
import { db } from './db.js';
import { settings } from './settings.js';
import { processLogo } from './images.js';
import { allClients, getClient, saveClient, deleteClient, normaliseClient, clientLogoId, clientFromPreset, CLIENT_PRESETS, SELF_ID } from './clients.js';
import { JOB_SECTIONS, EXTRA_TYPES, newExtraId } from './forms.js';
import { DEFECT_COLUMNS, COVER_FIELDS } from './inspection.js';
import { clientLogoUrls, logoThumb } from './clients-ui.js';
import { COLOURS } from './brand.js';
import { h, $, $$, render, go, bar, toast, ask, sheet, pickFile, uuid, friendlyError, onLeave, ICON } from './ui.js';

const SWATCHES = [COLOURS.primary, '#1E5B3F', '#00796B', '#1A237E', '#7A1F5C', '#B3261E', '#C25E00', '#37474F', '#111111'];

export async function adminClients() {
  const clients = await allClients();
  const jobs = await db.allJobs();
  const count = (id) => jobs.filter((j) => (j.clientId || SELF_ID) === id).length;
  const urls = await clientLogoUrls(clients);
  render(`${bar({ title: 'Client companies', back: '/settings' })}
    <main>
      <p class="hint">Each company gets its own logo and layout on site surveys and job reports, its own extra fields, and the addresses reports are emailed to.</p>
      <div class="card rows">${clients.map((c) => `<button class="row" data-id="${h(c.id)}">${logoThumb(urls[c.id], c.name)}
        <span class="row-main"><span class="row-title">${h(c.name)}${c.active || c.self ? '' : ' <span class="tag">Hidden</span>'}</span>
        <span class="row-sub">${count(c.id)} survey${count(c.id) === 1 ? '' : 's'} and jobs${c.reportTo ? ` · reports to ${h(c.reportTo)}` : ''}</span></span>
        <span class="row-chev">${ICON.chevron}</span></button>`).join('')}</div>
    </main>
    <div class="actions"><div class="fab-row"><button class="btn go" id="addClient">Add a client company</button></div></div>`);
  $$('[data-id]').forEach((b) => b.addEventListener('click', () => go(`/admin/client/${b.dataset.id}`)));
  $('#addClient').onclick = async () => {
    const have = new Set(clients.map((c) => c.preset).filter(Boolean));
    const key = await sheet(`<h3>Add a client company</h3>
      <p>Start from the layout of a company’s sample report, or from scratch.</p>
      <div class="client-pick">${Object.entries(CLIENT_PRESETS).map(([k, p]) => `<button type="button" data-k="${k}"><span class="client-logo"><img src="${p.logoFile}" alt=""></span>
        <span><span class="cp-name">${h(p.name)}</span><small>${p.style === 'modern' ? 'Modern layout' : 'Classic layout'}${have.has(k) ? ' · already added' : ''}</small></span></button>`).join('')}
        <button type="button" data-k="blank"><span class="client-logo">New</span><span><span class="cp-name">Another company</span><small>Set up the logo and layout yourself</small></span></button></div>
      <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button></div>`, (sh, close) => {
      sh.querySelector('[data-a="0"]').onclick = () => close(null);
      sh.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => close(b.dataset.k)));
    });
    if (!key) return;
    if (key === 'blank') { go('/admin/client/new'); return; }
    const c = await addPresetClient(key);
    toast(`${c.name} added`);
    go(`/admin/client/${c.id}`);
  };
}

/** Add a client from a ready-made layout, with its logo from the app. */
export async function addPresetClient(key, id = uuid()) {
  const c = clientFromPreset(key, id);
  try {
    const r = await fetch(CLIENT_PRESETS[key].logoFile);
    if (r.ok) {
      c.logoId = clientLogoId(id);
      await db.putBlob({ id: c.logoId, jobId: null, kind: 'logo', blob: await r.blob() });
    }
  } catch { /* no logo */ }
  return saveClient(c);
}

function sectionChecks(kind, list, on) {
  return `<div class="sec-list">${list.map((s) => `<label class="agree"><input type="checkbox" data-sec="${kind}" value="${h(s.id)}" ${on.includes(s.id) ? 'checked' : ''}>
    <span><strong>${h(s.title)}</strong><br><small>${h(s.fields.map((f) => f.label).join(' · '))}</small></span></label>`).join('')}</div>`;
}

function extraList(kind, extra) {
  return `${extra.length ? `<div class="lines">${extra.map((f, i) => `<button type="button" class="line" data-extra="${kind}" data-i="${i}">
      <span class="line-main"><span class="line-name">${h(f.label)}</span><span class="line-sub">${h(EXTRA_TYPES[f.type] || f.type)}${f.required ? ' · must be filled in' : ''}${f.options?.length ? ` · ${h(f.options.join(', '))}` : ''}</span></span>
      <span class="row-chev">${ICON.chevron}</span></button>`).join('')}</div>` : '<p class="hint">None yet.</p>'}
    <button type="button" class="btn small" data-addextra="${kind}">Add a field</button>`;
}

async function editExtra(field) {
  const isNew = !field;
  const fd = field ? { ...field } : { label: '', type: 'text', options: [], required: false };
  return sheet(`<h3>${isNew ? 'New field' : 'Edit field'}</h3><form id="xf">
    <label class="field"><span>Field name</span><input class="input" name="label" value="${h(fd.label)}" placeholder="e.g. Store number"></label>
    <label class="field"><span>Type</span><select class="input" name="type">${Object.entries(EXTRA_TYPES).map(([k, v]) => `<option value="${k}" ${fd.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="field" id="optsf"><span>Choices <em>(one per line)</em></span><textarea class="input" name="options" rows="4">${h((fd.options || []).join('\n'))}</textarea></label>
    <label class="agree"><input type="checkbox" name="required" ${fd.required ? 'checked' : ''}><span>Must be filled in before signing</span></label>
    <div class="btns">${isNew ? '' : '<button type="button" class="btn danger" data-a="rm">Delete</button>'}<button type="button" class="btn" data-a="0">Cancel</button><button class="btn primary">Save</button></div></form>`, (s, close) => {
    const form = s.querySelector('#xf');
    const opts = () => { s.querySelector('#optsf').hidden = !['choice', 'multi'].includes(form.type.value); };
    form.type.addEventListener('change', opts);
    opts();
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    s.querySelector('[data-a="rm"]')?.addEventListener('click', () => close('remove'));
    form.onsubmit = (e) => {
      e.preventDefault();
      const label = form.label.value.trim();
      if (!label) { form.label.focus(); return; }
      const options = form.options.value.split('\n').map((x) => x.trim()).filter(Boolean);
      if (['choice', 'multi'].includes(form.type.value) && !options.length) { form.options.focus(); return; }
      close({ ...fd, id: fd.id || newExtraId(label), label, type: form.type.value, required: form.required.checked, options: ['choice', 'multi'].includes(form.type.value) ? options : [] });
    };
  });
}

export async function adminClient(id) {
  const isNew = id === 'new';
  let client = isNew ? normaliseClient({ id: uuid() }) : await getClient(id);
  if (!isNew && client.id !== id) { go('/admin/clients', { replace: true }); return; }
  const company = await settings.company();
  let logoBlob = client.logoId ? (await db.getBlob(client.logoId))?.blob || null : null;
  let logoUrl = logoBlob ? URL.createObjectURL(logoBlob) : '';
  onLeave(() => logoUrl && URL.revokeObjectURL(logoUrl));

  const read = () => {
    const f = $('#cf');
    const d = Object.fromEntries(new FormData(f));
    const secs = (kind) => $$(`[data-sec="${kind}"]`).filter((c) => c.checked).map((c) => c.value);
    client = normaliseClient({
      ...client,
      ...(client.self ? {} : { name: String(d.name || '').trim(), address: d.address, phone: d.phone, email: d.email, website: d.website, vatNumber: String(d.vatNumber || '').trim() }),
      style: d.style === 'classic' ? 'classic' : 'modern',
      ratTerm: d.ratTerm === 'Rat flap' ? 'Rat flap' : 'Ratstop',
      showDefinitions: !!f.showDefinitions.checked,
      contactLabel: String(d.contactLabel || '').trim(),
      engineerLabel: String(d.engineerLabel || '').trim(),
      coverLabels: Object.fromEntries(['customerName', 'siteAddress', 'customerPhone', 'customerEmail'].map((k) => [k, String(d[`cl_${k}`] || '').trim()]).filter(([, v]) => v)),
      columns: DEFECT_COLUMNS.filter((c) => f[`col_${c.id}`]?.checked).map((c) => ({ id: c.id, label: String(d[`coll_${c.id}`] || '').trim() || c.label })),
      estimate: !!f.estimate.checked,
      estimateValidDays: Number(d.estimateValidDays) || 14,
      paymentDetails: d.paymentDetails || '',
      contactSign: !!f.contactSign.checked,
      colour: /^#[0-9a-f]{6}$/i.test(String(d.hex || '').trim()) ? d.hex.trim() : d.colour || client.colour,
      surveyTitle: String(d.surveyTitle || '').trim(), jobTitle: String(d.jobTitle || '').trim(),
      refLabel: String(d.refLabel || '').trim(), refRequired: !!f.refRequired.checked,
      reportTo: String(d.reportTo || '').trim(), reportCc: String(d.reportCc || '').trim(),
      sendToCustomer: !!f.sendToCustomer.checked, showPrices: !!f.showPrices.checked,
      showContractor: client.self ? false : !!f.showContractor?.checked,
      termsMode: d.termsMode, terms: d.terms || '',
      active: client.self ? true : !!f.active?.checked,
      survey: { ...client.survey },
      job: { ...client.job, sections: secs('job') },
    });
  };

  const draw = () => {
    const swatches = SWATCHES.includes(client.colour) ? SWATCHES : [...SWATCHES, client.colour];
    render(`${bar({ title: isNew ? 'New client company' : client.name, back: '/admin/clients' })}
      <main><form id="cf" autocomplete="off">
        <div class="card">
          <h2>Company</h2>
          ${client.self ? `<p class="hint">Sanidrain’s own customers. Reports use Sanidrain’s company details and logo (${h(company.name)}), which you change in Company details and logo.</p>` : `
          <div class="logo-pick">
            <div class="logo-box">${logoUrl ? `<img src="${logoUrl}" alt="Client logo">` : '<span>No logo</span>'}</div>
            <div><button type="button" class="btn small" id="logoBtn">${logoUrl ? 'Change logo' : 'Add logo'}</button>
            ${logoUrl ? '<button type="button" class="link" id="logoDel" style="margin-left:10px">Remove</button>' : ''}
            <p class="hint" style="margin:6px 0 0">At the top of this client’s surveys and job reports.</p></div>
          </div>
          <label class="field"><span>Company name</span><input class="input" name="name" value="${h(client.name)}" autocapitalize="words"></label>
          <label class="field"><span>Address <em>(optional)</em></span><textarea class="input" name="address" rows="3" style="min-height:84px">${h(client.address)}</textarea></label>
          <div class="row2"><label class="field"><span>Phone <em>(optional)</em></span><input class="input" name="phone" type="tel" value="${h(client.phone)}"></label>
          <label class="field"><span>Email <em>(optional)</em></span><input class="input" name="email" type="email" value="${h(client.email)}"></label></div>
          <div class="row2"><label class="field"><span>Website <em>(optional)</em></span><input class="input" name="website" value="${h(client.website)}"></label>
          <label class="field"><span>VAT number <em>(optional)</em></span><input class="input" name="vatNumber" value="${h(client.vatNumber)}"></label></div>`}
        </div>
        <div class="card">
          <h2>Report look</h2>
          <div class="field"><span>Colour for headings and the top band</span>
            <div class="swatches">${swatches.map((c) => `<label><input type="radio" name="colour" value="${c}" ${c === client.colour ? 'checked' : ''}><span style="background:${c}" title="${c}"></span></label>`).join('')}</div>
            <input class="input" name="hex" placeholder="Or an exact colour, e.g. #7A1F5C" value="" autocapitalize="off" style="max-width:260px"></div>
          <div class="row2">
            <label class="field"><span>Survey title</span><input class="input" name="surveyTitle" value="${h(client.surveyTitle)}"></label>
            <label class="field"><span>Job report title</span><input class="input" name="jobTitle" value="${h(client.jobTitle)}"></label>
          </div>
          ${client.self ? '' : `<label class="agree"><input type="checkbox" name="showContractor" ${client.showContractor ? 'checked' : ''}><span>Show “Works carried out by ${h(company.name)}” with Sanidrain’s logo</span></label>`}
          <label class="agree"><input type="checkbox" name="showPrices" ${client.showPrices ? 'checked' : ''}><span>Show material prices and totals on job reports</span></label>
        </div>
        <div class="card">
          <h2>The client’s reference</h2>
          <label class="field"><span>What they call it</span><input class="input" name="refLabel" value="${h(client.refLabel)}" placeholder="e.g. Work order no., PO number, Claim ref"></label>
          <label class="agree"><input type="checkbox" name="refRequired" ${client.refRequired ? 'checked' : ''}><span>Must be filled in on every survey and job</span></label>
        </div>
        <div class="card">
          <h2>Emailing reports</h2>
          <label class="field"><span>Send surveys and reports to <em>(separate with commas)</em></span><input class="input" name="reportTo" value="${h(client.reportTo)}" inputmode="email" autocapitalize="off"></label>
          <label class="field"><span>Also copy (CC) <em>(optional)</em></span><input class="input" name="reportCc" value="${h(client.reportCc)}" inputmode="email" autocapitalize="off"></label>
          <label class="agree"><input type="checkbox" name="sendToCustomer" ${client.sendToCustomer ? 'checked' : ''}><span>Also send to the customer’s email on the job</span></label>
        </div>
        <div class="card">
          <h2>Survey inspection report</h2>
          <div class="choice">
            <label><input type="radio" name="style" value="classic" ${client.style === 'classic' ? 'checked' : ''}><span><strong>Classic</strong><br>Plain pages with the logo on the cover, like the Owl and Rentokil reports</span></label>
            <label><input type="radio" name="style" value="modern" ${client.style === 'modern' ? 'checked' : ''}><span><strong>Modern</strong><br>Logo and site on every page, company details at the bottom, like the Clear report</span></label>
          </div>
          <div class="field"><span>Name for the one-way rat valve</span><div class="choice" style="margin:4px 0 0">
            <label><input type="radio" name="ratTerm" value="Ratstop" ${client.ratTerm === 'Ratstop' ? 'checked' : ''}><span>Ratstop</span></label>
            <label><input type="radio" name="ratTerm" value="Rat flap" ${client.ratTerm === 'Rat flap' ? 'checked' : ''}><span>Rat flap</span></label></div></div>
          <label class="agree"><input type="checkbox" name="showDefinitions" ${client.showDefinitions ? 'checked' : ''}><span>Include the definitions pages (Ratstop, patch repair, double sealed manhole, confined space)</span></label>
          <h2 style="margin-top:14px">Cover page</h2>
          <div class="row2">${['customerName', 'siteAddress', 'customerPhone', 'customerEmail'].map((k) => `<label class="field"><span>Label for ${h(COVER_FIELDS[k].toLowerCase())}</span>
            <input class="input" name="cl_${k}" value="${h(client.coverLabels[k] || '')}" placeholder="${h(COVER_FIELDS[k])}"></label>`).join('')}</div>
          <div class="row2">
            <label class="field"><span>Client contact line <em>(blank: none)</em></span><input class="input" name="contactLabel" value="${h(client.contactLabel)}" placeholder="e.g. Rentokil Contact"></label>
            <label class="field"><span>Engineer line <em>(blank: none)</em></span><input class="input" name="engineerLabel" value="${h(client.engineerLabel)}" placeholder="e.g. Lead Drain Tech"></label>
          </div>
          <h2 style="margin-top:6px">Defect summary columns</h2>
          <div class="sec-list">${DEFECT_COLUMNS.map((c) => {
            const on = client.columns.find((x) => x.id === c.id);
            return `<div class="eng-row"><label class="check" style="padding:0"><input type="checkbox" name="col_${c.id}" ${on ? 'checked' : ''}></label>
              <input class="input" name="coll_${c.id}" value="${h(on?.label || c.label)}" aria-label="Column name"></div>`;
          }).join('')}</div>
          <h2 style="margin-top:6px">Estimate</h2>
          <label class="agree"><input type="checkbox" name="estimate" ${client.estimate ? 'checked' : ''}><span>Add an estimate page when the engineer prices the recommended works</span></label>
          <label class="field"><span>Estimate valid for (days)</span><input class="input" name="estimateValidDays" type="number" inputmode="numeric" min="1" value="${h(client.estimateValidDays)}" style="max-width:140px"></label>
          <label class="field"><span>Payment details at the bottom of the estimate <em>(e.g. bank name, IBAN, BIC)</em></span><textarea class="input" name="paymentDetails" rows="4" style="min-height:90px">${h(client.paymentDetails)}</textarea></label>
          <label class="agree"><input type="checkbox" name="contactSign" ${client.contactSign ? 'checked' : ''}><span>The site contact signs the survey too</span></label>
          <h2 style="margin-top:14px">Extra fields on the cover</h2>
          ${extraList('survey', client.survey.extra)}
        </div>
        <div class="card">
          <h2>Job report sections</h2>
          ${sectionChecks('job', JOB_SECTIONS, client.job.sections)}
          <h2 style="margin-top:14px">Extra job fields</h2>
          ${extraList('job', client.job.extra)}
        </div>
        <div class="card">
          <h2>Terms and conditions</h2>
          <div class="choice">
            <label><input type="radio" name="termsMode" value="company" ${client.termsMode === 'company' ? 'checked' : ''}><span>Sanidrain’s terms</span></label>
            ${client.self ? '' : `<label><input type="radio" name="termsMode" value="own" ${client.termsMode === 'own' ? 'checked' : ''}><span>This client’s own terms</span></label>
            <label><input type="radio" name="termsMode" value="none" ${client.termsMode === 'none' ? 'checked' : ''}><span>No terms on the report</span></label>`}
          </div>
          <textarea class="input terms-edit" name="terms" id="ownTerms" placeholder="The client’s terms">${h(client.terms)}</textarea>
        </div>
        ${client.self ? '' : `<label class="agree"><input type="checkbox" name="active" ${client.active ? 'checked' : ''}><span>Offer this company when starting a site survey</span></label>`}
        ${client.self || isNew ? '' : '<p style="text-align:center"><button type="button" class="link" id="del" style="color:var(--red)">Delete this client company</button></p>'}
      </form></main>
      <div class="actions"><div class="fab-row"><button class="btn go" id="save">${isNew ? 'Add client company' : 'Save'}</button></div></div>`);

    const showTerms = () => { $('#ownTerms').hidden = $('#cf').termsMode.value !== 'own'; };
    $$('[name=termsMode]').forEach((r) => r.addEventListener('change', showTerms));
    showTerms();
    $('#logoBtn')?.addEventListener('click', async () => {
      const file = await pickFile('image/*');
      if (!file) return;
      try {
        read();
        logoBlob = await processLogo(file);
        if (logoUrl) URL.revokeObjectURL(logoUrl);
        logoUrl = URL.createObjectURL(logoBlob);
        draw();
      } catch (e) { toast(friendlyError(e)); }
    });
    $('#logoDel')?.addEventListener('click', () => { read(); logoBlob = null; logoUrl = ''; draw(); });
    $$('[data-addextra]').forEach((b) => b.addEventListener('click', async () => {
      read();
      const r = await editExtra(null);
      if (r && r !== 'remove') client[b.dataset.addextra].extra = [...client[b.dataset.addextra].extra, r];
      draw();
    }));
    $$('[data-extra]').forEach((b) => b.addEventListener('click', async () => {
      read();
      const kind = b.dataset.extra;
      const i = Number(b.dataset.i);
      const r = await editExtra(client[kind].extra[i]);
      if (r === 'remove') client[kind].extra.splice(i, 1);
      else if (r) client[kind].extra[i] = r;
      draw();
    }));
    $('#del')?.addEventListener('click', async () => {
      const used = (await db.allJobs()).some((j) => j.clientId === client.id);
      if (used) {
        await ask({ title: 'This company has surveys or jobs', text: 'Untick “Offer this company when starting a site survey” to hide it instead. Its reports keep working.', ok: 'OK', cancel: 'Close' });
        return;
      }
      if (!(await ask({ title: `Delete ${client.name}?`, text: 'Its logo and layout are removed from this device.', ok: 'Delete', danger: true }))) return;
      await deleteClient(client.id);
      toast('Client company deleted');
      go('/admin/clients', { replace: true });
    });
    $('#save').onclick = async () => {
      read();
      if (!client.name) { toast('Enter the company name.'); $('[name=name]')?.focus(); return; }
      if (!client.self) {
        if (logoBlob) {
          client.logoId = clientLogoId(client.id);
          await db.putBlob({ id: client.logoId, jobId: null, kind: 'logo', blob: logoBlob });
        } else if (client.logoId) {
          await db.deleteBlob(client.logoId);
          client.logoId = null;
        }
      }
      await saveClient(client);
      toast(isNew ? `${client.name} added` : 'Saved');
      go('/admin/clients');
    };
  };
  draw();
}
