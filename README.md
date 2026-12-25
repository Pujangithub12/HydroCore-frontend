<div align="center">

# HydroCore

**Project management for hydropower developers**

Licences, forest clearances, contractors, running bills, site activities and the construction schedule of every project, in one place.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)

</div>

---

This repository holds the **web frontend** of HydroCore. It talks to the [HydroCore backend](https://github.com/Pujangithub12/HydroCore-backend), a REST API that stores the records and uploaded files.

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Users and roles](#users-and-roles)

## Features

| Module | What it covers |
|---|---|
| **Dashboard** | Overall progress against plan, upcoming and overdue payments, licences close to expiry, payments by contractor type |
| **Projects** | Capacity (MW), river, location, developer, start date and COD of each project |
| **Licences & PPA** | PPA, survey and generation licences for the hydropower plant, transmission line, NEB and DOEB, with status, expiry warnings and scanned copies |
| **Forest Documents** | Tree felling, forest land use, clearances and IEE/EIA, with validity dates and a movement log that shows which office holds each document and for how long |
| **Contractors** | Civil, hydro-mechanical and electrical contractors: contract amount, key dates, and how much has been billed, certified and paid |
| **Running Bill** | Interim payment certificates (IPCs): abstract of cost, measurements, summary, invoice and complete certification, with Excel import/export and a print-ready PDF of each IPC |
| **Inventory** | Daily material stock sheets (opening, received, used, closing, monthly cumulative), with one shared list of material names |
| **Construction Activities** | Headworks, penstock and powerhouse: monthly BOQ progress sheets for the weir, desander and gravel trap, plus daily manpower, equipment and material inventory logs. Every tab has a date-range filter with period totals, a search box, built-in help with the formulas used, and print layouts |
| **Work Progress** | Interactive Gantt planner: WBS tasks and milestones, drag to move or resize, dependencies with auto-scheduling, critical path, baseline comparison, and actual vs. planned progress |
| **Legal & Design Docs** | Upload, search and share legal documents and design drawings (drawing no. and revision), with per-document access control |

Also included: in-app notifications, user management with roles, and print-friendly layouts throughout.

## Tech stack

- **[React 19](https://react.dev)** with **TypeScript** (strict mode)
- **[Vite 8](https://vite.dev)** for the dev server and production build
- **[ExcelJS](https://github.com/exceljs/exceljs)** to import and export running bills as Excel workbooks
- **[Lucide](https://lucide.dev)** icons, with the **Inter** and **Plus Jakarta Sans** fonts
- Plain CSS, with no UI framework; hash-based routing, with no router dependency

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org) 20.19 or later (or 22.12 or later)
- A running instance of the [HydroCore backend](https://github.com/Pujangithub12/HydroCore-backend) (by default at `http://localhost:5000`)

### Install and run

```bash
git clone https://github.com/Pujangithub12/HydroCore-frontend.git
cd HydroCore-frontend
npm install
npm run dev
```

Open <http://localhost:5173>, create an account, then create your first project. The first account becomes the Super Admin.

### Production build

```bash
npm run build     # type-checks, then builds into dist/
npm run preview   # serves dist/ locally to try it
```

`dist/` is a static site: host it on any static web server or CDN, and point it at your backend with `VITE_API_URL`.

## Configuration

Settings are read from environment variables at build time. Put them in a `.env` file in the project root (it is git-ignored).

| Variable | Description | Default |
|---|---|---|
| `VITE_API_URL` | Base URL of the backend API | `http://localhost:5000/api` |

```bash
# .env
VITE_API_URL=https://api.example.com/api
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the dev server with hot reload on port 5173 |
| `npm run build` | Type-checks with `tsc` and builds the production bundle into `dist/` |
| `npm run preview` | Serves the production build locally |
| `npm run lint` | Runs ESLint, including the React Hooks rules |

## Project structure

```
src/
├── pages/            One file per page (Dashboard, RunningBill, ConstructionActivities, …)
├── components/       Shared UI: modals, forms, charts, pickers, filter bar, help popups
├── api.ts            HTTP client for the backend
├── useCollection.ts  Data hook: load, create, update and delete records
├── context.ts        Signed-in user, current project and navigation
├── types.ts          Shared data types
├── *Calc.ts          Calculations for bills, inventory and construction progress
├── billExcel.ts      Excel import and export of running bills
├── print.ts          Print / PDF helper
└── *.css             Styles, per area
```

## Users and roles

| Role | Access |
|---|---|
| **Super Admin** | Full control, including users and roles |
| **Manager** | Runs projects and can see the user list |
| **Finance** | Handles bills and payments |
| **User** | Day-to-day access to project records |

Roles are assigned on the **Users** page, which opens from the profile menu.

## Related repositories

- **[HydroCore-backend](https://github.com/Pujangithub12/HydroCore-backend)**: Express REST API, authentication and file storage
