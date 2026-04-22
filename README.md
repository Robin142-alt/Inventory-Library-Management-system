# St. Clare's Inventory Management System (SIMS)

A fully offline-first desktop inventory management system built for a Kenyan boarding secondary school environment. 

## 🛠️ Technology Stack
- **Frontend**: React (Vite)
- **Backend**: Node.js with Express (Local only)
- **Database**: SQLite (Local single file)
- **Desktop Wrapper**: Electron

## 🚀 Setup Instructions

1. **Prerequisites**: Ensure you have Node.js installed.
2. **Install Dependencies**: 
   Open a terminal in this directory and run:
   ```sh
   npm install
   ```
3. **Run Application**:
   For development mode, run:
   ```sh
   npm run dev
   ```
   *Note: This starts the Vite frontend, Express backend, and opens the Electron window.*

4. **Default Login**:
   - **Username**: `admin`
   - **Password**: `admin`

## 📁 Project Structure

- `main.js`: Electron desktop app entry point.
- `server/`: Backend folder containing the Express API and SQLite database configuration.
  - `database.js`: SQLite schema initialization and data seeding.
  - `index.js`: Express server and routes.
- `src/`: React frontend source code.
  - `App.tsx`: Main React component containing routes, navigation, and core UI.
  - `index.css`: Custom vanilla CSS with modern, rich aesthetics.

## ✨ Features Implemented
- Local SQLite database with normalized tables.
- Authentication with secure `bcryptjs` hashing.
- Desktop deployment using Electron.
- Rich, vanilla CSS-based aesthetics.
- Pre-seeded locations, categories, and an admin user.
- Dashboard with quick stats and recent movements.

## 📝 Next Steps
- Implement full CRUD for the Inventory.
- Complete the Item Movement module.
- Expand Consumables tracking.
