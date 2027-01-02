// The GrandJob Sanidrain manual. Shown in Help (offline) and built into the manual PDF.
//
// Markup, one block per paragraph (blank line between):
//   ## Heading          - bullet           1. numbered step
//   > note              **bold**           [[chapter-id|link text]]

export const MANUAL_UPDATED = '2026-11-30';

export const GROUPS = [
  { id: 'use', name: 'Using the app' },
  { id: 'admin', name: 'Setting up and running it' },
  { id: 'it', name: 'For your IT admin' },
];

export const CHAPTERS = [
  {
    id: 'start',
    group: 'use',
    title: 'Getting started',
    summary: 'What GrandJob Sanidrain does, where your data is kept, and setting up Sanidrain on a device.',
    body: `
GrandJob Sanidrain is the GrandJob Sanidrain app set up for Sanidrain's drain cleaning and pest control work. Every job starts with a **site survey**. Then the job itself records the work carried out, the materials used, before and after photos, and the customer's and engineer's signatures.

Sanidrain works for its own customers and as a contractor for other companies. Each survey and job is for one **client company**, and its PDFs come out in that company's layout, with its logo. See [[clients|Client companies]].

## Where your data is kept

Everything is stored **on the device**: no account, no server and no monthly bill. The app works with no signal. Your data only leaves the device when you email a survey or report, make a backup, or share stock through a folder you choose.

> Because the data is on the device, set up backups on day one. See [[backup|Backups and restore]].

## Activating a device

GrandJob Sanidrain only works for Sanidrain. A new install opens on the activation screen:

1. Tap **Send ID** and send the **Install ID** to your Sanidrain admin.
2. The admin makes an activation code for that ID and sends it back.
3. Paste the code and tap **Activate**.

Each code only works on the device it was made for. If you reinstall the app or clear its data, the device gets a new Install ID and needs a new code. Your Install ID is also shown in **Settings → About**.

### HQ devices

Codes for the office have **HQ device** ticked. See [[hq|HQ devices and the HQ dashboard]].

## Setting up Sanidrain

The first time you open the app, tap **Set up Sanidrain on this device**. There are five steps:

1. **Company:** Sanidrain's details are filled in from sanidrain.ie. The company name, website and logo are fixed. Check the address and contact details, and add the VAT number and VAT rate. The trades are fixed: drainage and pest control.
2. **Client companies:** Owl Pest Control, Rentokil and Clear Pest Control are already there with their logos and report layouts. Remove any you don't need, or add others.
3. **Engineers:** add everyone who will use the app. Each engineer's name prints on the surveys and reports they sign.
4. **Admin PIN:** choose a 6-digit PIN. It protects company settings, client companies, the stock list, backups and deleting signed jobs.
5. **Terms and conditions:** the template is based on the terms on sanidrain.ie. Check it before use. Customers accept these before they sign.

Tap **Finish setup** and you're ready to start site surveys.

## Setting up a second device

Don't set up every phone from scratch. On the first device, make a backup (**Settings → Backup and restore → Share a backup file**). On the new device, tap **Restore from a backup**, enter the backup password and choose **Company setup only**. The new device gets the company details, client companies with their logos and layouts, terms, email settings, engineers, PIN and stock list, but none of the surveys or jobs.

Then, in **Settings**, pick the engineer who uses that device.

## Next steps

- [[surveys|Site surveys]]
- [[jobs|Doing a job]]
- [[clients|Client companies]]
- [[email|Sending reports by email]]
- [[backup|Backups and restore]]
`,
  },
  {
    id: 'surveys',
    group: 'use',
    title: 'Site surveys',
    summary: 'The survey inspection report: customer, site drawing on a Google Maps screenshot, defect summary, findings, recommendations, photos and estimate.',
    body: `
Every job starts with a site survey. It makes a **survey inspection report** in the layout of the client company: the same sections, in the same order, as the reports they already get.

## Start a site survey

On the list, tap **Start a site survey** and choose the client company. Fill in:

- The client's **job reference** (for example their R… or CP… number). Some clients need it on every survey. For Sanidrain's own customers it can be left empty, and the survey reference (such as **SS-261130-K7QP**) is used.
- The client's contact, if the client wants one on the cover (Rentokil does).
- The customer's name, address, phone and email.

Everything saves as you type.

## Site drawing: Google Maps and drawing on it

1. Tap **Open in Google Maps**. The Maps app opens at the customer's address. Tap the layers button and choose **Satellite**.
2. Zoom in on the property and take a screenshot (on most phones: power and volume down together).
3. Come back to the app and tap **Add the screenshot**. Your newest screenshots are at the top of the gallery.
4. **Crop:** drag over the part to keep (leave out the search box and buttons), then tap **Apply crop**.
5. **Lines:** choose **Storm**, **Foul**, **Combined** or **Unknown**, and drag along each drain in the direction of flow. Each line gets an arrow at the end. Start a line at the end of another to carry it on.
6. **Labels:** choose **Label** and tap each manhole, gully or junction. Tap a ready-made code such as **FMH1** or **SG1** (the number goes up by itself), or type your own. Drag a label to move it; tap it to change or delete it.
7. **Manholes and damage:** choose **Manhole** and tap to put a **red square** on each manhole, or **Damage** to put a **yellow star** where a pipe is damaged. Drag one to move it, tap it again to remove it. The report's key explains both.
8. **Zoom:** pinch with two fingers to zoom in on a small area, and move two fingers to look around. Lines and labels go exactly where you put them, at any zoom. You can also use **+** and **−**, **Move** to drag the picture with one finger, and **Fit** to see it all again. On a PC, use the mouse wheel.
9. **Undo** takes back the last thing you drew. Tap **Done**.

To change it later, tap **Edit drawing**. On a Windows PC or tablet, take a screenshot with Windows key + Shift + S, then tap **Paste the screenshot** (or press Ctrl+V).

> The drawing goes on its own page with the note "This sketch is not to scale and does not represent the exact routing of the drainage system."

## Defect summary

One row for each location, with how many of each item it needs: Ratstops, patches, bungs, jet wash, gully grids, rubber adaptors, covers, proofing and so on. The columns are the client's own. Labels from the site drawing appear as buttons, so **+ FMH1** adds a row for FMH1.

## Works carried out on day of survey

Add anything done on the day. Leave it empty and the report says N/a.

## Defect photos

Take or pick a photo of each defect. Tap **Draw on it** to add red arrows and circles, a **yellow star** where the pipe is damaged, or a **red square** for a manhole. Photos are numbered in the order the findings mention them, so **Picture 1** is the first one a finding points to.

## Key findings and key recommendations

- **Survey carried out:** tick CCTV drain survey, smoke test, dye test or visual inspection. The first finding is written for you, for example "Survey – CCTV drain survey and smoke test were carried out, to identify rodent entry/exit points."
- For each finding or recommendation, enter the location (FMH1, SG, Other…), tap a ready-made phrase or type your own, and tap the photos it refers to. The report adds "(Pictures 2-3)" by itself.

## Estimate

For clients set up with an estimate (Clear Pest Control, and Sanidrain's own customers), add a line for each item: product, description, VAT rate, quantity and rate. Products from the stock list fill in their price. The estimate page shows the totals, a VAT summary, the expiry date and the client's payment details.

## Sign-off

Tap **Finish survey**, then sign as the operator. If the client wants it, the site contact signs first, or you tap **Site contact not available to sign**.

The survey is then locked and its PDF can be emailed to the addresses saved for that client (see [[clients|Client companies]]). Then tap **Start the job now**, or start it later from the **Surveys** tab.

> To change a signed survey before its job starts, open it and tap **Reopen the survey to change it** (admin PIN). The signature is removed and it has to be signed again.
`,
  },
  {
    id: 'jobs',
    group: 'use',
    title: 'Doing a job',
    summary: 'Starting a job from its survey, the client sections, photos, materials, two signatures and the report.',
    body: `
## Start the job

Jobs start from a finished site survey: tap **Start the job** on the survey. The customer, site and client details come across, along with the recommended works and the likely cause. The job is in the **Jobs** tab until it's signed.

Fill in the job title, the work carried out, and the sections the client uses for job reports. The standard ones are:

- **Drainage works:** method, cause found, outcome, flow test, CCTV after works and waste removed.
- **Pest control:** treatment, each bait station or trap, each RatStop or rat flap fitted, products used and the safety advice given.
- **Follow-up:** further works and the next visit.

Everything saves as you type, so you can leave and come back.

## Photos

Add **before** and **after** photos with **Take photo** or **From gallery**. Each photo is stamped with the date and the job reference. If you try to get sign-off with no after photos, the app asks if you're sure.

## Materials

- **Add from stock list:** search your stock list and pick items. In "Warehouse and vans" mode, the list shows how many are in your van.
- **Other item:** type in anything that isn't on the list.
- Mark each line **chargeable** or **non-chargeable**. If the client's reports show prices, there are two tables with totals and VAT. If not, the report lists the materials without prices.

## Sign-off

Tap **Get sign-off** and hand the device to the customer:

1. The customer checks the summary, reads and accepts the terms, confirms they're happy with the work, prints their name and signs.
2. The engineer then prints their name and signs.

Once both have signed, the job is locked. Stock used on the job comes off the stock figures at this point. See [[vans|Warehouse and vans]].

## The report

After signing you can:

- **Email the report.** The client's addresses are filled in (see [[email|Sending reports by email]]).
- **Share PDF** to WhatsApp, Drive or any other app.
- **Save PDF to…** a folder of your choice.

The PDF is in the client's layout: their logo and details, their title for the report, their reference, the site survey it followed, the work carried out, the client's sections, materials, every photo, the terms and both signatures.

> Deleting a signed job needs the admin PIN.
`,
  },
  {
    id: 'clients',
    group: 'admin',
    title: 'Client companies',
    summary: 'Each company Sanidrain works for: logo, report layout, sections, extra fields, email addresses and terms.',
    body: `
**Settings → Client companies** (admin PIN) lists the companies Sanidrain works for. **Sanidrain (own customers)** is always first: its reports use Sanidrain's own details and logo, in the modern layout.

## Ready-made: Owl, Rentokil and Clear

Owl Pest Control, Rentokil and Clear Pest Control are set up when the app is first set up, with their logos and the layout of their sample reports:

- **Owl Pest Control** and **Rentokil:** the classic layout, plain pages with the logo on the cover. Rentokil calls the one-way valve a **Rat flap** and has a **Rentokil Contact** on the cover.
- **Clear Pest Control:** the modern layout, with the logo and the site on every page, the company details at the bottom, and an estimate page. Add Clear's bank details in its settings: they print at the bottom of the estimate.

None of the client reports mention Sanidrain, as with the reports the clients already send.

## Adding a client company

Tap **Add a client company**, choose one of the ready-made layouts or **Another company**, then check:

- **Company:** name, logo, address, phone, email, website and VAT number.
- **Report look:** the colour for headings, what the client calls a survey and a job report, and whether material prices show on job reports. Tick **Show "Works carried out by Sanidrain"** only if the client wants Sanidrain named.
- **The client's reference:** what they call their job number, and whether every survey and job must have one.
- **Emailing reports:** the addresses surveys and reports go to, anyone to copy in, and whether the customer gets a copy too.
- **Survey inspection report:** classic or modern layout; Ratstop or Rat flap; whether the definitions pages are included; the cover page labels (for example "Contact name" instead of "Customer name"), the client contact and engineer lines; which defect summary columns appear and what they're called; the estimate page, how long estimates are valid, and the payment details; and whether the site contact signs too.
- **Extra fields on the cover:** the client's own fields, such as a store number. Each can be text, a number, a date, yes/no or a list of choices, and can be required before signing.
- **Job report sections:** untick what the client doesn't use, and add the client's own fields.
- **Terms and conditions:** Sanidrain's terms, the client's own, or none.

## Changes and old reports

Changes apply to new surveys and jobs. Signed ones keep the layout and details they were signed with.

To stop offering a company, open it and untick **Offer this company when starting a site survey**. A company with no surveys or jobs can be deleted.

> Client companies and their logos are part of the company setup, so they copy to other engineers' devices with **Company setup only** restores.
`,
  },
  {
    id: 'expenses',
    group: 'use',
    title: 'Expenses and receipts',
    summary: 'Adding receipts, reference numbers and sending an expense report to management.',
    body: `
Tap **Expenses** on the jobs list.

## Add a receipt

Tap **Add receipt**, take a photo of the receipt, then fill in the date, supplier, category, total, VAT, how it was paid and, if you want, the job it was for.

Each receipt gets a reference number, such as **EXP-SM-26-0001** (engineer's initials, year, number). The reference is printed on the receipt photo, so you can write it on the paper receipt too.

## Send an expense report

1. The first time, enter the **management emails** that expense reports go to.
2. Tap **Send report**. GrandJob Sanidrain builds a PDF with a reference such as **EXR-SM-26-001**. It lists every receipt by its reference, shows the totals and VAT, says how much the company owes you for things you paid for yourself, and includes every receipt photo.
3. The report is emailed to the management addresses.

Receipts in a sent report are locked so they can't be changed afterwards. **Send again** re-sends an earlier report.
`,
  },
  {
    id: 'vans',
    group: 'use',
    title: 'Warehouse and vans',
    summary: 'Stock in each van, requesting stock from HQ, approving requests and moving stock.',
    body: `
GrandJob Sanidrain can keep stock in two ways. HQ chooses in **Settings → Materials and stock → Stock locations and sync**:

- **One stock for the company:** jobs take items off one total.
- **Warehouse and vans:** stock is counted in the warehouse and in each engineer's van. Jobs take items out of the van of the engineer who signed the job.

## For engineers

Open **Settings → My van stock** to see what's in your van and the requests you've made.

To get more stock, tap **Request stock**, choose the items and quantities, add a note if you want, and tap **Send request**. You can cancel a request until HQ deals with it.

When you add materials to a job, the stock list shows how many of each item are in your van.

## For HQ

Requests appear in **Materials and stock → Van requests**. For each one you can:

- **Approve and move to van:** the items move from the warehouse to the engineer's van. You can send fewer than were asked for.
- **Reject:** give a reason, which the engineer sees.

To change stock without a request, open an item in **Materials and stock**:

- **Delivery or count:** add a delivery, or set the figure after counting, for any location.
- **Move stock:** move items between the warehouse and any van, or between vans.

Each item shows how many are in each location and the total.

> A van can show a minus figure if a job used more than the van had. Count the van and use **Delivery or count** to put it right.

For HQ and engineers to see the same figures, the devices need to share stock. See [[sync|Sharing stock between devices]].
`,
  },
  {
    id: 'hq',
    group: 'admin',
    title: 'HQ devices and the HQ dashboard',
    summary: 'Which devices count as HQ, why the admin PIN isn’t enough, and the dashboard of everyone’s work.',
    body: `
## Who is HQ

A device is **HQ** when it was activated with an **HQ activation code**. Those codes are made with Sanidrain's private code-maker tool, with **HQ device** ticked. Only HQ devices can:

- approve or reject van requests
- add, move or count **warehouse** stock, and change the **materials list**
- add tools, **book tools out** to engineers, change tool details or retire a tool
- **assign one-off jobs** to engineers. See [[assign|Assigned jobs]]
- see the **HQ dashboard**

Once one HQ device exists in the shared stock folder, every device accepts those changes **only from HQ devices**. This holds even if someone else knows the admin PIN. Any such change from another device is ignored and listed under **Security**. Engineers' devices also stop showing those screens.

Engineers can still use stock on jobs, ask for van stock and cancel the request, check their tools, report faults, hand tools back, and do everything with customers, repeat visits and their own jobs.

**Why it can't be faked:** an HQ code is signed with Sanidrain's private key. It's also made for the device's own **signing key**, the key that signs its stock records. A copied HQ code does nothing on another device.

## One person on several devices

The operations director can be HQ on a **phone and a PC** at the same time. Make one HQ code for each device, give both the **same name** (for example "Mary – Operations director") and tick **HQ** on each. The Security list and the dashboard show HQ by that name.

## Making a device HQ

- **New install:** send the **Install ID** from the activation screen. Make the code with **HQ device** ticked.
- **Already in use:** open **Settings → About → Make this an HQ device**. Send the **HQ ID** shown there. Paste the HQ code you get back, then tap **Activate as HQ**.

The first time a device becomes HQ, it vouches for the HQ-type changes other devices made before there was an HQ device, so every device keeps the same stock history.

## Deactivate a lost device or a leaver's device

An HQ device can lock GrandJob Sanidrain on any other device in the shared folder, including another HQ device:

1. Open **Settings → HQ dashboard** and find the device under **Devices**. The same button is in **Stock locations and sync**, under **Security**.
2. Tap **Deactivate** and confirm.
3. When that device next syncs, it sends its latest work to the folder and locks. The list then changes from **Not locked yet** to **Locked**.

A locked device shows only a **Device deactivated** screen, even after a restart. Nothing on it is erased. To undo it, tap **Reactivate** on any HQ device. The locked device opens again at its next sync, or when someone taps **Check again** on it.

> Deactivating works through the shared folder. A device that stays offline, has stopped syncing or has lost access to the folder can't lock. Wait for **Locked** before you take away its access to the folder. If a phone was stolen, take away its access and erase it with Google's Find My Device straight away instead of waiting.

Only HQ devices can deactivate or reactivate. Each request is signed, so one made up or changed by hand in the folder is ignored. The device needs a version of the app with this feature.

## Reports for review

When there's an HQ device in the shared stock folder, engineers' surveys and signed jobs go to **HQ first**, not straight to the customer or client company.

- **Engineer:** finish the survey or sign off the job as usual. It goes to HQ by itself at the next sync, with its photos, drawings and signatures. The engineer's phone shows **HQ review: Waiting for HQ review**, then **Reviewed by …** once HQ has dealt with it. Email and Share aren't shown on the engineer's phone. If HQ says a report hasn't arrived, tap **Send it again**.
- **HQ:** the home screen has a **For review** tab, and the dashboard has a **Reports for review** tile. Open a report, then:
  - **Edit the survey** or **Edit the job** to change wording, findings, materials, photos or the drawing. Tap **Done editing** when finished. The signatures stay as they are. Stock isn't changed by HQ's edits.
  - **Approve and email** opens the usual email screen. The report is sent from HQ.
  - **Approve without emailing** marks it as reviewed, for example when it goes to the client another way. Share PDF and Save PDF are there too.
- The report then says **Reviewed by HQ: name, date** under the signatures.

A report is checked when it arrives: it must be signed by the engineer's device key, so one changed on the way, or made up, is ignored and listed under **Security**. Review on one HQ device. If the operations director has a phone and a PC, both see the report, and once one approves it, it leaves the list on the other. After HQ approves it, the report is cleared from the shared folder.

Reports are **encrypted** before they leave the engineer's phone. Only HQ devices can open them: other engineers, and anyone else who can see the shared folder, can't.

- **Update the HQ devices first.** If no HQ device has a version that reads encrypted reports, finished reports wait on the engineer's phone and say so. Once an HQ device is updated and has synced, they go by themselves.
- **A new or replaced HQ device** may show **Encrypted for other HQ devices** next to reports sent before it was added. They open after the engineer's phone, or another HQ device that has them, next syncs, and then the new device syncs.
- **Unencrypted reports from older versions** are encrypted, and the old copy is emptied, when an updated HQ device syncs. Your cloud service may keep the earlier copy in its **version history** for a while. In Dropbox that is 30 days or more, depending on the plan. To remove it sooner, delete the emptied files ending in **.gjreview.json**, then open **Deleted files** on dropbox.com and choose **Permanently delete**. Don't delete files ending in **.gjsealed.json**, **.gjreviewkeys.json** or **.gjsync.json**.

## The HQ dashboard

**Settings → HQ dashboard** (or the **HQ** button on the home screen of an HQ device) shows on one screen:

- **Tiles:** signed today, in progress, repeat visits due, assigned jobs not started, reports for review, van requests waiting, low stock, tools to check and security warnings. Tap one to go there.
- **Today:** every engineer's surveys and jobs signed or started today, with the value.
- **Last 14 days:** jobs signed per day, and a table per engineer.
- **In progress:** open surveys and jobs, oldest first.
- **Assigned jobs**, **repeat visits**, **stock**, **tools** and the **devices** in the shared folder.

It needs stock sync on to see other engineers' work. Each device shares a one-line summary of each job: reference, customer, first line of the site address, engineer, status and value. Photos and reports stay on the device. On a PC the dashboard spreads into columns, and on a phone it's one column.
`,
  },
  {
    id: 'customers',
    group: 'use',
    title: 'Customers and sites',
    summary: 'Saved customers fill in new surveys and jobs; one customer can have several sites.',
    body: `
Customers are saved **automatically** when a survey or job is signed: their name, phone, email and the site address. Next time, tap **Saved customers** on a new survey or job, find them, and pick the site. Everything is filled in.

- **Settings → Customers and sites** lists everyone. Search by name, phone, email or address.
- A customer can have **several sites**, for a landlord, a property manager or a chain of shops. Each site can have its own contact and a note for engineers, such as "key with neighbour".
- **Usually through** says which client company the work normally comes through, such as Owl or Rentokil. New surveys for them start with that client.
- A customer's page shows their jobs, surveys and repeat visits. **Start a site survey for them** starts one already filled in.

A job is matched to a saved customer by email, then phone, then name and site. Saved details are never overwritten by a job, only filled in where missing.

With stock sync on, the customer list is shared with every device. **Delete this customer** removes them on every device, but their jobs and reports are kept.
`,
  },
  {
    id: 'assign',
    group: 'use',
    title: 'Assigned jobs',
    summary: 'HQ gives an engineer a one-off job, and it appears on their phone with a reminder.',
    body: `
For one-off jobs. For work that comes round regularly, set up [[visits|repeat visits]] instead.

## At HQ: assign a job

Open **Settings → Assigned jobs → Assign a job**, or tap **Assign a job** on the HQ dashboard:

1. Choose the customer and the site. For someone new, choose **New customer** and type their name and address. They're saved to the customer list.
2. Say what the job is, such as **Blocked drain in the yard**.
3. Choose the **engineer** and the **date**.
4. Add **instructions**, such as the arrival time, where the keys are or who to ask for. Only engineers and HQ see them: they're never on the customer's report.
5. Choose whether it starts with **a site survey** or **the job report**, then tap **Assign this job**.

**Assigned jobs** then shows each one as not started, started or done. Open one to change it, give it to another engineer or **cancel** it. Once an HQ device exists, only HQ devices can assign, change or cancel jobs.

## On the engineer's phone

- The job appears at the top of the home screen, under **Assigned to** and the engineer's name.
- Tap it for the address, phone number, map and instructions. Tap **Start** and the survey or job opens already filled in, with HQ's instructions at the top.
- A **notification** appears at 8 am on the day, once the job has reached the phone.

> The job arrives when the phone syncs: when GrandJob Sanidrain is opened, and every 5 minutes while it's open. A phone where the app stays closed doesn't get new jobs, so ring the engineer about anything urgent.

The engineer's name on the phone (**Settings → Engineer using this device**) must be the one HQ chose. Phones on a version from before this feature show the job under **Repeat visits**, without the instructions. Update them first.
`,
  },
  {
    id: 'visits',
    group: 'use',
    title: 'Repeat visits and reminders',
    summary: 'Contracts with regular visits, such as a bait station check every 6 weeks, with reminders.',
    body: `
For contracts with regular visits, such as **pest control every 6 weeks** or **drain jetting every 3 months**.

## Setting one up

**Settings → Repeat visits → Set up repeat visits**, or **Set up repeat visits** on a customer's page:

1. Choose the customer and the site.
2. Say what's done each visit, such as **Bait station check**, and how often: every 6 weeks.
3. Pick the date of the next visit and the engineer (or **Anyone**).
4. Choose whether each visit starts with **the job report** (a follow-up visit) or **a site survey**.

## What's due

- The home screen shows **N repeat visits are due this week**.
- **Repeat visits** lists **Due now** (including overdue), **This week** and **Later**. Tap **Start visit**.
- On phones, a **notification** appears at 8 am on the day each visit is due. Allow notifications when asked. On Windows, a reminder appears when the app is opened on a day something is due.

## Doing a visit

**Start visit** opens a job already filled in with the customer and site. It also brings over the **bait stations, RatStops and products** from the last visit, with each station's status cleared, ready to check. When the job is signed, the next visit date moves on, counted from the day of the visit.

Pause or end a contract by changing its **Status**.
`,
  },
  {
    id: 'tools',
    group: 'use',
    title: 'Tools',
    summary: 'The tool register: who has each jetter, camera and locator; checks, faults and history.',
    body: `
The tool register keeps track of the **kit**: jetters, CCTV cameras, locators, rods, pumps, gas detectors and so on. It records who has each item, its condition, and when it was last used.

## Engineers: My tools

**Settings → My tools** lists the tools booked out to you.

- **Check my tools:** tick each tool you have with you, then confirm. Anything not ticked is reported **missing** to HQ.
- Tap a tool to say it **needs repair**, that it's **missing**, that it's **fine now**, or that you **handed it back** to HQ.
- On a job, tick the **Tools used**. This isn't printed on the customer's report. It shows HQ when each tool was last used, and on which job.

## HQ: Tool register

**Settings → Tool register** (admin PIN) lists every tool by who has it: HQ first, then each engineer.

- **Add a tool:** give its name, type, serial number, asset tag and service date.
- Open a tool to book it out to an engineer, change its status, or set its next service or calibration date.
- Each tool has a full **history**: who had it, every move, checks, faults and jobs.
- Tools that need repair, are missing, or are due a service within 2 weeks are flagged at the top.

With stock sync on, the register is the same on every device, and every change is signed. See [[sync|Stock sync]].
`,
  },
  {
    id: 'email',
    group: 'admin',
    title: 'Sending reports by email',
    summary: 'Sending directly with SMTP (Gmail, Outlook, Microsoft 365) or through the email app.',
    body: `
GrandJob Sanidrain can send reports in two ways. Set it up in **Settings → Email** (admin PIN).

- **Directly (SMTP):** GrandJob Sanidrain sends the email itself, from your company address, with the PDF attached. It can copy the office in on every report automatically.
- **Through the email app:** with no SMTP set up, GrandJob Sanidrain opens the device's email app with the message, recipients and PDF filled in, and you tap send.

Pick your provider, enter the details and tap **Send a test email**.

## Gmail and Google Workspace

You need an **app password**, not your normal password:

1. Turn on 2-Step Verification for the account.
2. Go to Google Account → Security → 2-Step Verification → **App passwords**, and create one called GrandJob Sanidrain.
3. Enter that 16-letter password in GrandJob Sanidrain.

## Outlook.com and Microsoft 365

Choose **Outlook / Microsoft 365**, then **Sign in with Microsoft** (recommended):

1. Tap **Sign in with Microsoft** and sign in to the mailbox reports should come from, in the browser that opens.
2. Back in GrandJob Sanidrain, check the **From email** and tap **Send a test email**.

No password is kept in GrandJob Sanidrain: Microsoft gives the device a sign-in that GrandJob Sanidrain renews by itself. Each device signs in on its own (sign-ins aren't copied in backups).

- The mailbox still needs **Authenticated SMTP** switched on. In Microsoft 365, an admin does this in the Microsoft 365 admin centre → Users → the user → Mail → Manage email apps.
- If sign-in says you need admin approval, see [[it-microsoft|Microsoft 365 (OneDrive and SharePoint)]].
- **Mailbox password** still works for now, but Microsoft is switching password sign-in for SMTP off by default from the end of December 2026. If test emails fail with "Basic authentication is not supported", switch to **Sign in with Microsoft**.

## Your own domain

Use the SMTP server, port, user name and password from your email host. Port 465 uses SSL; port 587 uses STARTTLS.

> A mailbox password is stored on the device so reports can be sent automatically. Anyone with the device and the admin PIN can see it. With **Sign in with Microsoft** there is no password to see.
`,
  },
  {
    id: 'materials',
    group: 'admin',
    title: 'Materials and the stock list',
    summary: 'The stock list, ready-made items, units, custom fields, deliveries and low-stock warnings.',
    body: `
Open **Settings → Materials and stock** (admin PIN).

## Adding items

- **Add ready-made items:** choose from more than 300 common items for your trades. Tick the ones you use and tap **Add items**.
- **Add material:** add your own item with a name, code, unit, price before VAT, stock level, a low-stock warning level, and whether it's chargeable by default.
- Names and units are searchable drop-downs: start typing and pick a match, or keep typing your own.

Only items for the trades in your company details appear when engineers add materials to a job.

## Stock levels

- Stock goes down automatically when a job is signed.
- **Delivery or count** adds a delivery or corrects the figure after a count.
- Items at or below their low-stock level are flagged, and Settings shows how many are low.
- Each item keeps a history of every change, with who made it and why.

## Custom fields

**Custom fields** lets you add your own fields to every item: text, number, yes/no or a choice list. For each field you choose whether it prints on reports.

## Warehouse and vans

To count stock per van, see [[vans|Warehouse and vans]]. To keep the same stock list and figures on every device, see [[sync|Sharing stock between devices]].
`,
  },
  {
    id: 'sync',
    group: 'admin',
    title: 'Sharing stock between devices',
    summary: 'How stock sync works, setting it up for HQ and engineers, and fixing problems.',
    body: `
Stock sync keeps the stock list, stock figures and van requests the same on every phone, tablet and PC in the company. It works through **one shared folder**. Phones pick it from a cloud app such as Dropbox, or sign in to Google Drive. Windows PCs use the synced folder. The Microsoft 365 and Dropbox sign-ins only appear on phones once they are set up for this edition.

## How it works

Each device keeps **its own file** in the shared folder. The file holds only the changes that device made, such as "2 rat flaps used on job SD-41" or "delivery of 50 into the warehouse".

- A device only ever writes to its own file, so devices never overwrite each other.
- Every device reads everyone else's file and adds the changes up, so everyone ends up with the same figures.
- Devices without signal carry on working. Their changes are shared next time they're online, and nothing is lost.
- When a device's file reaches about 4 MB, its oldest changes move into **history files** next to it (names with **.a0001**, **.a0002** and so on). Nothing is added up or deleted, so the figures stay exact. Don't delete these files from the folder.
- If a device still has an older version of the app, splitting waits and a message says which device to update. Above 15 MB it goes ahead anyway: the older version still gets the right figures, but it may warn that records are "missing from its file". Updating it stops that.

## What is shared and what isn't

**Shared:** the stock list (new items, price and detail changes), every stock change (jobs, deliveries, counts, moves), and van requests with their approvals and rejections.

**Not shared:** jobs, photos, reports, expenses and company settings. Those stay on each device and in its backups.

## When it syncs

When GrandJob Sanidrain opens, a few seconds after any stock change, every 5 minutes while it's open, and when you tap **Sync now**. The materials list shows when this device last synced.

## Setting it up

**HQ, once:**

1. Create one folder, for example **GrandJob Stock**, in Google Drive (a shared drive is best, see below).
2. Share it with **edit** access with every engineer's account.
3. In GrandJob Sanidrain, go to **Materials and stock → Stock locations and sync**, choose how stock is kept, choose **Google Drive**, **sign in** and paste the folder's link. Tap **Connect folder**.
4. Make a backup to give to the engineers.

**Each engineer's device:**

1. **Restore from a backup → Company setup only**, then pick the engineer in Settings.
2. Open **Stock locations and sync**, sign in with the engineer's own account and tap **Connect folder**.
3. Check the device name (for example "Ciara's phone"), so HQ can tell devices apart.

**Windows PCs:** choose **A synced folder on this PC** and pick the same folder inside OneDrive, Google Drive or Dropbox for desktop. No sign-in is needed.

**If HQ set it up on a PC:** the backup can't carry the PC's folder to a phone. On each phone, connect the same folder as below.

**A folder from a cloud app (Android):** install the cloud app, such as Dropbox, and sign in to it. Accept the shared folder there first. Then tap **Choose folder**, open the menu (☰), tap the cloud app, open the stock folder and tap **Use this folder**. If the app isn't in the menu, it doesn't offer folders: for Google Drive, use the **Google Drive** choice instead.

To change your mind, tap another choice. **Don't share** keeps stock on this device only.

> Google Drive is in **beta**: until Google approves GrandJob Sanidrain, only the first 100 people to sign in with Google can use it, and Google shows an "unverified app" warning first.

## New, replaced and lost devices

- **New device:** set it up as above. It reads the whole history from the folder.
- **Replaced or lost phone:** set up the new phone the same way. The old phone's changes stay in the folder and still count. If the old phone is lost, **Deactivate** it from an HQ device. See [[hq|HQ devices]].
- **Stopping a device:** **Stop syncing on this device**. Its earlier changes still count on the other devices.

> Don't delete files from the shared folder. It doesn't undo anything: other devices keep a copy of every change and put it back.

## Signed records: changes made by hand are caught

Every stock record is **signed** by the device that made it, with a key that never leaves that device. Each device remembers every other device's key the first time it sees it, and checks every record against it. So:

- A record **edited by hand** in the shared folder is spotted. The original record is kept, and a warning appears.
- **Made-up records**, or records sent in another device's name, fail the check and are ignored.
- A whole file **replaced with a new key** is flagged. The old records still count.
- Records **deleted** from a device's file are listed as missing. The other devices still have them.

The warnings appear under **Security** in **Stock locations and sync**. That card also lists every device in the folder, with a short key code such as **4F2A-91C0**. You can check a code against the one shown on that device's own screen.

- **Accept new key:** only when you know a device was reset or replaced. Its records signed with the new key are then accepted.
- **Block:** that device's new records are ignored from now on. Its earlier records are kept. The device itself keeps working.
- **Deactivate** (HQ devices only): locks the app on that device when it next syncs. See [[hq|HQ devices]].

Tools, customers and repeat visits are shared and signed in the same way.

Approving requests, warehouse stock, the materials list and tool bookings can be locked to **HQ devices**. See [[hq|HQ devices]].

**To lock it down further:** use a Google **shared drive** and give engineers the **Contributor** role. They can add and edit files but not delete them. Keep version history on, and keep HQ's own backups.

## When the numbers look wrong

1. Tap **Sync now** on both devices and check that each shows a recent **Last sync**.
2. Check both devices are connected to the same folder and that the engineer's account can open it.
3. If stock really is wrong, count it and use **Delivery or count**. Don't try to edit the sync files.

Common problems:

- **"Sign in again to keep stock syncing":** sign in again in **Stock locations and sync**. Sign-ins can expire, for example after a password change.
- **The folder can't be read or saved to:** it was moved, renamed or unshared. Share it again, or paste the new link and tap **Connect folder**.
- **"There's no folder … in this Dropbox":** check the spelling, and that the engineer accepted the shared folder in Dropbox (**Add to my Dropbox**).
- **"Can't open the stock folder any more":** the folder was moved or Android removed access. Choose it again.
- **"That link is to a file":** copy the link to the folder itself, not to a file inside it.
- **"Made by a newer GrandJob Sanidrain":** another device has a newer version. Update this device.
- **Sign-in says you need admin approval, or access is blocked:** the company's IT admin has to allow GrandJob Sanidrain once. See [[it-microsoft|Microsoft 365]], [[it-google|Google Drive]] or [[it-dropbox|Dropbox]].
`,
  },
  {
    id: 'backup',
    group: 'admin',
    title: 'Backups and restore',
    summary: 'Encrypted backups, cloud copies, automatic backups and restoring onto another device.',
    body: `
Open **Settings → Backup and restore** (admin PIN).

## Backup password

Backups are encrypted (AES-256) with a backup password. Without it a backup can't be opened, by anyone, including us. Write it down somewhere safe.

## Where backups go

- **Copies on the device:** the last few backups are kept on the device. **Save a dated copy to…** puts one anywhere you like.
- **Cloud storage:** send every backup to Google Drive, OneDrive, Dropbox, Box or another cloud service, up to 3 at once. See [[cloud|Cloud storage]].
- **Share a backup file:** send a backup to another device or person.

## Automatic backups

Choose daily or weekly, with or without photos. Automatic backups run when GrandJob Sanidrain is opened and one is due, and after each signed job. (Android doesn't let apps like this run while they're closed.)

## Restoring

Tap **Restore from a backup file** here, or **Restore from a backup** on the welcome screen of a new device. Choose the file, enter the backup password, then choose:

- **Everything:** jobs, photos, expenses, settings and stock. Use this for a new or replacement device.
- **Company setup only:** company details, logo, terms, email settings, engineers, PIN and the stock list. Use this to set up another engineer's device.

> Restoring everything replaces what's on the device. Back it up first if it holds anything you need.

## Archiving old jobs

Photos take up nearly all the space, and every backup carries them. **Space on this device → Archive old jobs** removes the photos of old signed jobs, but only once their PDFs are safe in the cloud (see [[cloud|Cloud storage]]).

1. Choose how old: 3, 6, 12 or 24 months since signing.
2. If some PDFs aren't in the cloud yet, tap **Save … missing PDFs** first.
3. Tap **Archive**. Job details, signatures and the cloud PDFs stay. Only the photos on this device go.

An archived job shows a note at the top. PDFs made on the device after archiving have no photos, so send the cloud copy instead.
`,
  },
  {
    id: 'cloud',
    group: 'admin',
    title: 'Cloud storage',
    summary: 'Backups and report PDFs in Google Drive, OneDrive, Dropbox, Box and other cloud services.',
    body: `
Open **Settings → Cloud storage** (admin PIN). It does two things: keeps backups in the cloud, and keeps a copy of every signed report and survey PDF in a cloud folder.

## Backups in the cloud

Tap **Add a cloud place**. You can add up to 3, for example Google Drive and Dropbox, so there's always a second copy.

- **Android:** the "Save to" screen opens. Open its menu (☰) and pick the cloud app: **Drive**, **OneDrive**, **Dropbox**, **Box**, **Nextcloud**, **MEGA**, **pCloud**… The app has to be installed and signed in. Choose a folder and tap **Save**.
- **Windows:** choose a folder inside a cloud folder synced to the PC: Google Drive for desktop (usually **G:\\My Drive**), **OneDrive**, **Dropbox**, **iCloud Drive** or **Box Drive**.

Every backup then updates the same file in each place. Most cloud services keep earlier versions of the file too. **Back up to all places now** does it straight away. If a place stops working (for example after signing out of that app), it shows **access lost**: remove it and add it again.

## Report and survey PDFs

Choose where signed PDFs should go:

- **Google Drive (sign in with Google), on Android:** sign in once. Reports go into a **Sanidrain reports** folder in My Drive. To use a folder the whole office can see, tap **Use a shared Google Drive folder…** and paste the folder's link.
- **A folder from another cloud app, on Android:** for apps that offer folders in the picker, such as Dropbox, Nextcloud or OneDrive.
- **A synced cloud folder, on Windows:** any folder in Google Drive, OneDrive, Dropbox, iCloud Drive or Box Drive.

From then on, each signed survey and job report is saved there automatically as a PDF. Tick or untick **Signed site surveys** and **Signed job reports** to choose which. If there's no signal, the PDF waits and is sent the next time the app is opened. You can also tap **Send waiting PDFs now**. Each report also has a **Save to…** button to send it again.

## Other ways

- **Share PDF** sends a report to any app: Google Drive, OneDrive, Dropbox, WhatsApp, email…
- **Save PDF to…** saves one copy wherever you pick.
- **Share a backup file** and **Save a dated copy to…** are in **Backup and restore**.

> Report PDFs contain customers' personal details. Use a business cloud account, share the folder only with the people who need it, and see [[privacy|Privacy and data protection]].
`,
  },
  {
    id: 'privacy',
    group: 'admin',
    title: 'Privacy and data protection (GDPR)',
    summary: 'What the app keeps, where it goes, and how to answer a customer’s data request.',
    body: `
Sanidrain Environmental A to Z Ltd is the **controller** of its own customers' personal data. When Sanidrain works for a client company such as Owl, Rentokil or Clear Pest Control, that company is the controller and Sanidrain is its **processor**: follow the client's instructions and its own privacy terms. The data protection statement printed on Sanidrain's reports is clause 10 of **Settings → Terms and conditions**. Have it checked by whoever handles GDPR for Sanidrain.

## What the app keeps

- Customer names, addresses, phone numbers and emails, signatures, and photos and drawings of the property.
- The customer list (name, contact details and sites), shared with every device through stock sync when that's switched on.
- Engineer names and signatures, job details, materials and expenses.
- No tracking, no advertising and no analytics. Nothing is sent to the app's maker.

## Where it goes

- **On the device:** in the app's private storage. Android's own device backup is switched off for the app, so data isn't copied to Google that way.
- **Backups:** encrypted with your backup password (AES-256) before they leave the device, wherever they go.
- **Report and survey PDFs:** **not** encrypted. They go only where you send them: by email, **Share**, **Save PDF to…**, or a folder in **Cloud storage**.
- **Stock sync files** hold stock, tools, repeat visits, assigned jobs (with HQ's instructions) and the **customer list** (names, contact details and sites), plus a one-line summary of each job. They are signed but **not** encrypted, so keep the shared folder to staff only.
- **Reports waiting for HQ review:** encrypted in the shared folder. Only HQ devices can open them.
- **Sign-ins** (Google, Microsoft, Dropbox) are kept on the device and used only to reach the account you chose.

## Cloud and email providers

Google, Microsoft, Dropbox, Box and similar services store data for Sanidrain, so they're processors. Use **business** accounts, which come with a data processing agreement (DPA). Keep report folders shared only with staff who need them, and turn on two-step sign-in for those accounts.

## A customer asks about their data

- **To see it or get a copy:** find the job, then **Share PDF** or **Email the report**.
- **To correct it:** fix the details and send a new report. Keep a note of what changed.
- **To delete it (when Sanidrain doesn't have to keep it):** delete the customer in **Customers and sites** (this removes them on every device), delete the job on each device (admin), and delete the PDFs from the cloud folder and emails. Older backups age out as new ones replace them. Encrypted backups kept elsewhere should be deleted by hand if needed.
- Answer within one month. Complaints go to the Data Protection Commission, www.dataprotection.ie.

## Keeping it safe

- Keep the admin PIN, the backup password and the activation code tool private.
- Lock phones with a PIN or fingerprint. If a device is lost, tell the office: deactivate it from an HQ device ([[hq|how]]), change the passwords of the cloud accounts it used and sign it out of them.
- Reports are normally kept for 6 years for tax and accounting, then deleted.
`,
  },
  {
    id: 'pin',
    group: 'admin',
    title: 'Admin PIN and engineers',
    summary: 'What the PIN protects, changing it, and managing engineers.',
    body: `
## The admin PIN

The 6-digit PIN protects company details and logo, terms, email settings, materials and stock, engineers, backup and restore, stock sync, and deleting signed jobs.

- Once unlocked, admin settings stay open for 5 minutes. **Lock admin settings now** locks them straight away.
- **Change admin PIN** asks for the current PIN first.
- Five wrong tries locks the PIN pad for a minute.

> Keep a note of the PIN somewhere safe in the office. It can't be reset. See [[trouble|Problems and questions]] if it's forgotten.

## Engineers

**Settings → Engineers** lists everyone who uses GrandJob Sanidrain. On each device, **Engineer using this device** chooses who new jobs, expenses and van requests belong to.
`,
  },
  {
    id: 'windows',
    group: 'admin',
    title: 'Tablets and Windows PCs',
    summary: 'The tablet layout and the Windows 11 version.',
    body: `
## Tablets

Turned sideways (or on any screen 900 pixels wide or more), GrandJob Sanidrain shows the list on the left and the chosen job or receipt on the right. Forms use two columns and the signature pad is bigger.

## Windows 11

Install with **GrandJob-Sanidrain-Setup.exe**. Until the installer is signed, Windows shows "Windows protected your PC": click **More info → Run anyway**. New versions install over the old one and keep your data.

- **Email:** sends directly with SMTP. Without SMTP it opens your email program, and you attach the saved PDF from the folder that opens next to it.
- **Backups:** choose a Google Drive for desktop folder (for example G:\\My Drive\\GrandJob Sanidrain) as well as copies on the PC.
- **Stock sync:** choose **A synced folder on this PC** and pick the shared folder in OneDrive, Google Drive or Dropbox for desktop.
- **Photos:** from the built-in camera or from image files.
`,
  },
  {
    id: 'it-microsoft',
    group: 'it',
    title: 'Microsoft 365 (OneDrive and SharePoint)',
    summary: 'Approving GrandJob Sanidrain in Microsoft Entra ID and sharing the stock folder.',
    body: `
GrandJob Sanidrain uses Microsoft 365 for two things, each with its own sign-in: **stock sync** (small files in one shared folder) and, if chosen, **sending reports by email** from a mailbox. It never reads email, calendars or other files.

## What GrandJob Sanidrain asks for

Delegated permissions, used on behalf of the signed-in person only:

- **Files.ReadWrite.All** (stock sync): read and write files the person can open, so it can use a folder someone else shared with them or a SharePoint library.
- **User.Read** (stock sync): the person's name and email address, to show who's signed in.
- **SMTP.Send** (email): send email as the signed-in mailbox through smtp.office365.com. It can't read the mailbox.
- **openid, email:** the mailbox address, to send from it.
- **offline_access:** stay signed in, so sync and email work without signing in every hour.

For email, the mailbox also needs **Authenticated SMTP** allowed (Microsoft 365 admin centre → Users → the user → Mail → Manage email apps). This is needed even with token sign-in.

## Allowing GrandJob Sanidrain in your organisation

If your tenant lets users consent to apps, people just sign in and accept. If it doesn't, they see "Need admin approval". To allow GrandJob Sanidrain for everyone:

1. Have one person try to sign in, so GrandJob Sanidrain appears in your tenant.
2. In the Microsoft Entra admin centre, go to **Enterprise applications → GrandJob Sanidrain → Permissions** and click **Grant admin consent**.

You can limit who can use it with **Users and groups** on the same app ("Assignment required").

## The shared folder

- **OneDrive:** create the folder, share it with each engineer with **Can edit**, and copy the link.
- **SharePoint:** use a folder in a document library the engineers can edit, and copy its link.

Each person signs in with their own work account. Engineers' accounts must be in your organisation, or guests with access to the folder.

## Windows PCs

On PCs, GrandJob Sanidrain can use the folder through the OneDrive sync app instead (for SharePoint: **Sync** or **Add shortcut to My files** first), with no sign-in.

## Removing access

Sign out in GrandJob Sanidrain, or remove the app in **Enterprise applications** (all users) or at myapps.microsoft.com (one user).
`,
  },
  {
    id: 'it-google',
    group: 'it',
    title: 'Google Drive and Google Workspace',
    summary: 'The beta limit, allowing GrandJob Sanidrain in Workspace, and sharing the stock folder.',
    body: `
GrandJob Sanidrain uses Google Drive only for stock sync: to read and write small files in one shared folder.

> Google Drive sync is in **beta**. GrandJob Sanidrain asks for full Drive access so it can use a folder shared by someone else, and Google hasn't yet completed its review of that. Until it does, people see an "unverified app" screen first (tap **Advanced → Go to GrandJob Sanidrain**), and only the first 100 people to sign in with Google can use it. Microsoft 365 and Dropbox don't have this limit.

## What GrandJob Sanidrain asks for

- **See, edit, create and delete your Google Drive files:** used only for the stock folder you connect.

## Google Workspace

If your admin limits third-party apps, people see a message that access is blocked. In the Google Admin console, go to **Security → Access and data control → API controls → Manage third-party app access**, find GrandJob Sanidrain, and set it to **Trusted** or **Limited**. Then people in your domain can sign in.

## The shared folder

- **My Drive:** create the folder, share it with each engineer as **Editor**, and copy its link.
- **Shared drive:** create the folder in a shared drive where the engineers are Content managers or Contributors, and copy its link.

## Windows PCs

On PCs, GrandJob Sanidrain can use the folder through Google Drive for desktop instead (choose **A synced folder on this PC**), with no sign-in and no beta limit.

## Removing access

Sign out in GrandJob Sanidrain, or remove GrandJob Sanidrain at myaccount.google.com → Security → Your connections to third-party apps.
`,
  },
  {
    id: 'it-dropbox',
    group: 'it',
    title: 'Dropbox and Dropbox teams',
    summary: 'Allowing GrandJob Sanidrain, team folders and sharing the stock folder.',
    body: `
GrandJob Sanidrain uses Dropbox only for stock sync: to read and write small files in one shared folder.

## What GrandJob Sanidrain asks for

- **Read and write files and folders:** for the stock folder you connect. GrandJob Sanidrain needs full Dropbox access because an "app folder" can't see a folder someone shared with you.
- **Account details:** the person's name and email address, to show who's signed in.

## The shared folder

1. Create the folder, for example **/GrandJob Stock**, and share it with each engineer with **Can edit**.
2. Each engineer accepts the share (for personal accounts, **Add to my Dropbox**).
3. Everyone enters **the same path** in GrandJob Sanidrain, such as /GrandJob Stock. If an engineer moved the shared folder somewhere else in their Dropbox, they enter their own path instead.

## Dropbox teams

- **Team folders and team spaces:** GrandJob Sanidrain detects a team space and starts paths from the team root, so a team folder has the same path for everyone, such as /GrandJob Stock.
- **App permissions:** if your team admin limits which apps members can connect, ask them to allow GrandJob Sanidrain in the Dropbox Admin console.

## Windows PCs

On Android phones, choose **A folder from a cloud app** and pick the stock folder in the Dropbox app. On PCs, GrandJob Sanidrain can use the folder through the Dropbox desktop app instead (choose **A synced folder on this PC**), with no sign-in.

## Removing access

Sign out in GrandJob Sanidrain, or remove GrandJob Sanidrain at dropbox.com → Settings → Connected apps.
`,
  },
  {
    id: 'credits',
    group: 'admin',
    title: 'Credits and licences',
    summary: 'Who made the app, and the logos, map imagery and libraries it uses.',
    body: `
GrandJob Sanidrain was made by **Andrei B. A.** for **Sanidrain Environmental ATOZ LTD**, built on GrandJob.

## Logos and pictures

- The Sanidrain name and logo are © Sanidrain Environmental ATOZ LTD.
- Owl Pest Control, Rentokil and Clear Pest Control names and logos are trademarks of their owners. They appear only on reports made for those companies.
- Site drawings are drawn on Google Maps screenshots. Map imagery © Google and its data providers; the site drawing page says so.
- The pictures on the definitions pages come from Sanidrain's report templates.

## Software

- **Android:** Capacitor and its plugins (MIT licence), AndroidX (Apache License 2.0), Google Play services sign-in (Android SDK licence), Eclipse Angus Mail and Activation and Jakarta Activation (Eclipse Public License 2.0 and Eclipse Distribution License 1.0).
- **Windows:** Electron and Chromium (MIT and BSD licences), electron-builder (MIT licence), Nodemailer (MIT-0 licence).

The full list is in **Settings → About → Credits and licences**.
`,
  },
  {
    id: 'trouble',
    group: 'use',
    title: 'Problems and questions',
    summary: 'Quick answers when something doesn’t work.',
    body: `
## A test email fails

- **Gmail:** use an app password, not your normal password. See [[email|Sending reports by email]].
- **Microsoft 365:** Authenticated SMTP must be on for the mailbox. "Basic authentication is not supported" means your admin has switched off password sign-in for SMTP.
- **Check:** the server, port and security setting match what your email host gives.

## Backups don't reach Google Drive

Tap **Change Google Drive location** and, in the picker, choose **Drive** from the menu (not "Recent" or "Downloads"). Other locations can't be updated automatically.

## Stock figures differ between devices

See **When the numbers look wrong** in [[sync|Sharing stock between devices]].

## I've lost the backup password

A backup can't be opened without it. Set a new password in **Backup and restore**, and make a new backup straight away.

## I've forgotten the admin PIN

The PIN can't be reset. The only way back is to clear GrandJob Sanidrain's data (Android: Settings → Apps → GrandJob Sanidrain → Storage → Clear storage), then on the welcome screen choose **Restore from a backup → Everything**. The PIN goes back to what it was when that backup was made, and anything done since that backup is lost.

## I've got a new phone

On the old phone, **Back up now**. On the new phone, **Restore from a backup → Everything**. If you use stock sync, sign in again in **Stock locations and sync** and tap **Connect folder**.
`,
  },
];

export const chapter = (id) => CHAPTERS.find((c) => c.id === id);

/** Split a chapter body into blocks: {t:'h'|'p'|'ul'|'ol'|'note', text|items}. */
export function parseBody(body) {
  const blocks = [];
  for (const raw of String(body).trim().split(/\n\s*\n/)) {
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines[0].startsWith('## ')) {
      blocks.push({ t: 'h', text: lines[0].slice(3) });
      lines.shift();
      if (!lines.length) continue;
    }
    if (lines.every((l) => l.startsWith('- '))) blocks.push({ t: 'ul', items: lines.map((l) => l.slice(2)) });
    else if (lines.every((l) => /^\d+\.\s/.test(l))) blocks.push({ t: 'ol', items: lines.map((l) => l.replace(/^\d+\.\s/, '')) });
    else if (lines[0].startsWith('> ')) blocks.push({ t: 'note', text: lines.map((l) => l.replace(/^>\s?/, '')).join(' ') });
    else blocks.push({ t: 'p', text: lines.join(' ') });
  }
  return blocks;
}

/** Plain text of an inline string: no ** markers, links become their text. */
export const plain = (s) => String(s).replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[\[[\w-]+\|(.+?)\]\]/g, '$1');

/** Search every chapter. Returns [{chapter, heading, snippet}], best matches first. */
export function searchHelp(query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const hits = [];
  for (const c of CHAPTERS) {
    let heading = '';
    const sections = [{ heading: '', text: `${c.title} ${c.summary}`, show: c.summary, boost: 3 }];
    for (const b of parseBody(c.body)) {
      if (b.t === 'h') { heading = b.text; sections.push({ heading, text: heading, boost: 2 }); continue; }
      sections.push({ heading, text: plain(b.text || b.items.join(' ')), boost: 1 });
    }
    let best = null;
    for (const s of sections) {
      const lower = s.text.toLowerCase();
      const where = `${c.title} ${s.heading}`.toLowerCase();
      if (!words.every((w) => has(lower, w) || has(where, w))) continue;
      const score = words.reduce((n, w) => n + (has(lower, w) ? s.boost : 0), 0);
      if (!best || score > best.score) best = { chapter: c, heading: s.heading, snippet: snippetOf(s.show || s.text, words[0]), score };
    }
    if (best) hits.push(best);
  }
  return hits.sort((a, b) => b.score - a.score);
}

// Words match at the start of a word: "app" finds "app password", not "approval".
const isWordChar = (ch) => /[\p{L}\p{N}]/u.test(ch);
const has = (text, word) => {
  let index = text.indexOf(word);
  while (index !== -1) {
    const previous = index === 0 ? '' : [...text.slice(0, index)].at(-1);
    if (!previous || !isWordChar(previous)) return true;
    index = text.indexOf(word, index + 1);
  }
  return false;
};

function snippetOf(text, word) {
  if (text.length <= 140) return text;
  const i = Math.max(0, text.toLowerCase().indexOf(word));
  let start = Math.max(0, i - 50);
  if (start) start = text.indexOf(' ', start) + 1;
  let end = Math.min(text.length, start + 140);
  if (end < text.length) end = text.lastIndexOf(' ', end);
  const body = text.slice(start, end).replace(/[\s.,:;]+$/, '');
  return `${start ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}
