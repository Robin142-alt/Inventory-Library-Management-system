# School Deployment Guide

This guide is written for a Kenyan secondary school where one main office computer does most of the data entry and a few shared computers or phones may connect over the local network.

## Recommended Setup

Use this pattern:

1. One main office computer in the bursar's office, store, or administration office.
2. One printer for requisitions, stock sheets, and audit work.
3. Optional shared LAN access from the library, store, or another office computer.
4. Paper slips for departments that do not have regular computer access.

This system works best when the main office computer is the source of truth.

## Which Windows Package to Use

Use one of these files from [release](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/release>):

- [St Clare's Inventory System Setup 1.0.0.exe](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/release/St Clare's Inventory System Setup 1.0.0.exe>)  
  Best for the main school office computer.

- [St Clare's Inventory System 1.0.0.exe](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/release/St Clare's Inventory System 1.0.0.exe>)  
  Good when you want a portable copy without a full installer.

## First Installation

1. Install or open the app on the main office computer.
2. Launch the app.
3. Log in with:
   - username: `admin`
   - password: `admin`
4. Go to Users and create named staff accounts for the bursar, storekeeper, librarian, lab technician, and auditor as needed.
5. Start entering:
   - locations
   - textbooks
   - store items
   - tagged assets

## Where the Live Data Is Stored

In the packaged Windows app, live data is stored in:

- `%APPDATA%\\StClaresInventorySystem\\database.sqlite`
- `%APPDATA%\\StClaresInventorySystem\\backups\\`

This means:

- uninstalling the app does not automatically remove school data
- backups can be copied to USB
- the same machine keeps its records between restarts

## How to Share on the School LAN

The main office computer runs the backend on port `4000` and can also serve the app to shared browsers on the same local network.

To use LAN sharing:

1. Keep the app open on the main office computer.
2. Open the Operations page.
3. In the LAN section, note the listed school network address.
4. On another computer or phone on the same network, open:

```text
http://MAIN-OFFICE-IP:4000/#/operations
```

Example:

```text
http://192.168.0.107:4000/#/operations
```

Use LAN access mainly for:

- quick stock counts
- viewing operations tools
- occasional office access from a second machine

Keep heavy data entry on the main office computer where possible.

## Recommended Daily Workflow

### Textbooks

- record issue by student, class, subject, term, and year
- use the Textbooks page for returns and overdue follow-up

### Stores

- departments send paper requisition slips
- storekeeper enters or approves requisitions in the Stores page
- goods received are entered when stock arrives
- issues are captured after approval

### Assets

- use tagged assets for ICT equipment, projectors, lab equipment, furniture, gas cylinders, and other high-risk items
- record damage, loss, repair, and condemnation in the Assets page

### Stock Counts

- print blank count sheets from Operations
- count physically in store, lab, dorm, or library
- enter final counts in Operations from the office computer or a LAN client

## Recommended Backup Routine

At the end of each working day:

1. Open Operations.
2. Click `Create Local Backup`.
3. Click `Download Full JSON Backup`.
4. Copy that downloaded JSON file to:
   - a USB flash drive
   - one second office computer

The system also creates automatic local backups every 6 hours.

## Restore and Recovery

You have two restore options in Operations:

1. `Restore` from a saved local backup already on the machine
2. `Import Backup File` from a downloaded JSON backup

Before restoring, the system creates a safety backup of the current live data.

Use restore when:

- the current data has been damaged
- a machine was reset
- you are moving back to a known good backup

## Low-Computer School Operating Model

This is the recommended model for schools with limited ICT equipment:

1. Main office computer:
   - all final stock entry
   - all approvals
   - all official backups

2. Printed forms:
   - requisition slips
   - stock count sheets
   - issue and return support paperwork

3. Shared LAN devices:
   - only for quick counts or occasional review

4. Audit routine:
   - weekly checks for consumables
   - termly full checks for textbooks and assets

## Troubleshooting

### LAN clients cannot open the app

Check that:

- the main office computer is on
- the app is open on that computer
- both devices are on the same router or school network
- Windows Firewall allows local access on port `4000`

### The app opens but data looks missing

Check whether you are using:

- the live packaged app data folder
- a restored older backup
- the local dev copy instead of the packaged school copy

### Backup restore fails

Use a backup created by this system's JSON export or local backup feature. Invalid files are rejected before restore.

## Admin Notes

- keep the main office computer plugged into power during working hours
- avoid running multiple separate copies of the live system on different office machines
- treat the main office machine as the master record
- keep at least two backup copies outside the live machine
