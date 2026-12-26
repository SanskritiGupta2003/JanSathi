# JanSathi — Hackathon demo guide

## Run

1. Open JanSathi.html in Chrome or Edge. No installation or API key is required.
2. The first launch creates four fictional records in browser storage. Use the same browser and file location to retain them.
3. Open JanSathi-Pitch.pptx in PowerPoint or LibreOffice Impress for the eight-slide pitch.

## Live demo (about 5 minutes)

1. Dashboard — explain the four sample records and open the overdue water complaint.
2. Reminder center — select **Run reminder check**. Reminders are calculated from recorded dates. The same alert is recorded at most once per day.
3. Open the complaint — select **Draft follow-up**, edit the text and copy it. The official link opens a separate website. No message is sent automatically.
4. Record a follow-up in the timeline. Set the next follow-up date if needed.
5. Attach a mock PDF or image as **Resolution proof**. Confirm the checkbox and select **Close grievance**.
6. Return to the dashboard. The resolved count increases, and the timeline and evidence remain available.
7. Select **Add grievance** to demonstrate a fresh submission record. Enter a reference from a fictional submission and an expected response date.

## Opening pitch

“A citizen reports a broken streetlight and receives a reference number. What happens next? JanSathi keeps that reference, the deadline, follow-up history and resolution evidence together. Citizens use the official channel themselves, while JanSathi helps them keep track.”

## Implementation

- Responsive HTML, CSS and JavaScript interface.
- IndexedDB stores records and evidence locally in the browser.
- Deadline alerts use calendar dates. The app checks on launch and every minute while open.
- Follow-up messages use a deterministic template populated with the record details.
- Closure requires a resolution-proof attachment and citizen confirmation.

## Boundaries

This is a local, single-browser prototype. It has no account system, cloud sync, background delivery, live government status integration or AI service. Clearing browser data can erase records. Use fictional files for the demo and avoid sensitive personal information. Official portal rules and response dates must be checked by the citizen.

## Build path for a production version

1. Split the interface into React pages and reusable components.
2. Add an authenticated API with per-user authorization and persistent database records.
3. Store evidence privately with validated uploads and controlled access.
4. Add a scheduled reminder worker and consent-based delivery.
5. Test accessibility, date boundaries, ownership and closure requirements before deployment.
