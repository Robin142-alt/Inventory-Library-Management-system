# St. Clare's Inventory Management System

Offline-first inventory, stores, textbooks, asset, and audit control for a Kenyan secondary school environment.

## What It Covers

- textbooks issued and returned by student
- stores requisitions and goods received
- issue and return tracking
- tagged assets and asset event history
- audit discrepancies and follow-up
- stock counts, printable sheets, backups, and LAN sharing

## Deployment Outputs

Windows packages are built into [release](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/release>):

- [St Clare's Inventory System Setup 1.0.0.exe](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/release/St Clare's Inventory System Setup 1.0.0.exe>)
- [St Clare's Inventory System 1.0.0.exe](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/release/St Clare's Inventory System 1.0.0.exe>)

## School Deployment Guide

See [docs/DEPLOYMENT_GUIDE.md](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/docs/DEPLOYMENT_GUIDE.md>) for:

- office installation steps
- LAN use on shared computers
- daily backup routine
- restore and recovery steps
- recommended low-computer school workflow

Use [docs/ACCEPTANCE_CHECKLIST.md](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/docs/ACCEPTANCE_CHECKLIST.md>) during installation sign-off on the main office computer and one second LAN client.

## Local Development

Requirements:

- Node.js
- npm

Install dependencies:

```sh
npm install
```

Run the development app:

```sh
npm run dev
```

Build the frontend:

```sh
npm run build
```

Build Windows packages:

```sh
npm run package:win
```

## Default Login

- Username: `admin`
- Password: `admin`

## Key Runtime Paths

- local dev database: [server/database.sqlite](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/server/database.sqlite>)
- local dev backups: [server/backups](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/server/backups>)

Packaged Windows app data is stored under:

- `%APPDATA%\\StClaresInventorySystem\\database.sqlite`
- `%APPDATA%\\StClaresInventorySystem\\backups\\`

## Project Structure

- [main.js](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/main.js>) - Electron entry point
- [server/index.js](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/server/index.js>) - Express API and LAN app hosting
- [server/database.js](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/server/database.js>) - SQLite schema and migrations
- [src/App.tsx](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/src/App.tsx>) - routes and shell layout
- [src/pages](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/src/pages>) - app modules
- [scripts/package-win.js](</C:/Users/user/Desktop/PROJECTS/ST CLARES/StClaresInventorySystem/scripts/package-win.js>) - staging-based Windows packaging helper
