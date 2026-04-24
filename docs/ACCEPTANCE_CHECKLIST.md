# Deployment Acceptance Checklist

Use this after installing the system on the main school office computer and before daily use begins.

## Main Office Computer

1. Launch the installed app.
2. Confirm the app opens without an internet connection.
3. Log in with:
   - username: `admin`
   - password: `admin`
4. Confirm these sections open:
   - Dashboard
   - Stores
   - Inventory
   - Assets
   - Operations
   - Textbooks
   - Audits
   - Users
5. Confirm the app creates local data under:
   - `%APPDATA%\\StClaresInventorySystem\\database.sqlite`
   - `%APPDATA%\\StClaresInventorySystem\\backups\\`

Expected result:

- the app opens normally
- login works
- navigation works
- the packaged app stores data in the roaming folder

## Backup and Restore Readiness

1. Open Operations.
2. Confirm the Backup Folder path is shown.
3. Click `Create Local Backup`.
4. Confirm at least one restore point appears.
5. Click `Download Full JSON Backup`.
6. Confirm the JSON file downloads successfully.

Expected result:

- local backup appears in the restore list
- JSON backup downloads without errors

## LAN Access Check

1. Keep the main office app open.
2. Open Operations on the main office computer.
3. Note the LAN address shown there.
4. On a second computer on the same network, open:

```text
http://MAIN-OFFICE-IP:4000
```

5. Confirm the login page loads.
6. Log in with a test user or admin account.
7. Open:

```text
http://MAIN-OFFICE-IP:4000/#/operations
```

8. Confirm the Operations page loads.

Expected result:

- the second machine can reach the app over the local network
- login works
- the Operations page loads from the browser

## Stores Workflow Check

1. Create one sample requisition.
2. Approve it.
3. Issue it.
4. Create one sample goods-received note.

Expected result:

- requisition moves through the correct statuses
- stock increases on receipt
- stock decreases on issue

## Textbook Workflow Check

1. Add one textbook item in Inventory.
2. Add one student in Textbooks.
3. Issue the textbook to the student.
4. Return the textbook.

Expected result:

- textbook loan is recorded
- return is recorded
- overdue and loan views update correctly

## Asset Workflow Check

1. Add one item as a tracked asset.
2. Give it an asset tag and serial number.
3. Record one sample event such as `REPAIR` or `DAMAGE`.

Expected result:

- asset appears in Asset Control
- event history records the change

## Audit Workflow Check

1. Create a stock count from Operations.
2. Enter a variance for at least one item.
3. Confirm the saved count appears in recent sessions.

Expected result:

- the count is saved
- the variance is visible for review

## Daily Operating Sign-Off

Confirm the school team understands:

1. the main office computer is the master record
2. departments may still use paper requisition slips
3. backups must be taken daily to USB and a second machine
4. LAN access is for light shared use, not parallel heavy data entry on many machines

## Go-Live Decision

Go live when all of the following are true:

- login works on the main office computer
- local backup works
- LAN browser access works on at least one second machine
- one requisition workflow succeeds
- one textbook workflow succeeds
- one asset workflow succeeds
- the office staff know the daily backup routine
