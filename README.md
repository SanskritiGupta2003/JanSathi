# JanSathi — Smart Public Grievance Tracker

JanSathi is a citizen-centric, local-first prototype for tracking public grievances after submission. Built for HLT-WEB-20.

## Run the demo

1. Download the repository using **Code → Download ZIP** and extract it.
2. Open **JanSathi.html** in Chrome or Edge.
3. Explore the four fictional records on the dashboard.
4. Open a grievance, draft a follow-up, attach resolution proof and confirm closure.
5. Open **JanSathi-Pitch.pptx** for the eight-slide presentation.

## Features

- Search grievances by title, reference or department and filter by deadline status.
- Track expected response dates and next follow-up dates.
- Record activity and deadline changes in the timeline.
- Group evidence by type and view attachment sizes.
- Download a text history report with an evidence index.
- Switch main interface labels between English and Hindi.
- Open official grievance portals separately.

## Project files

| File | Purpose |
| --- | --- |
| JanSathi.html | Standalone application |
| JanSathi-Pitch.pptx | Hackathon presentation |
| JanSathi-Demo-Guide.md | Demo script and implementation guide |

## Technology and limits

The prototype uses HTML, CSS, JavaScript and IndexedDB. Records and evidence remain in the current browser. Reminder checks run while the app is open. Follow-up drafts use a local template and are never sent automatically.

There is no government account access, live status integration, cloud sync or background notification service. Use fictional data for the demo. Clearing browser data may erase saved records.
