# Birth Monitoring System — Backend API (`BirthMonitoring-Backend`)

Express.js and Prisma ORM backend service powering the **Birth Monitoring System (BMS)** web portal and mobile application.

## Overview

This service handles authentication and role-based access control (RBAC), multi-tenant facility isolation (RHU, BHS, and referral hospitals), maternal and prenatal clinical records, Clinical Decision Support System (CDSS) risk evaluation, inter-clinic referrals, real-time messaging, scheduled notifications, and offline sync endpoints.

## Tech Stack

- **Runtime & Framework**: Node.js (CommonJS), Express 5
- **Database & ORM**: Prisma ORM (`@prisma/client`), PostgreSQL / Supabase (`@supabase/supabase-js`)
- **Authentication & Security**: JWT (`jsonwebtoken`), `bcryptjs`, Google Auth Library, Firebase Admin SDK, Helmet, CORS, `express-rate-limit`
- **Real-Time & Jobs**: Socket.IO, `node-cron`
- **File Uploads & Email**: Multer, Resend
- **Validation**: Zod

## Project Structure

```text
BirthMonitoring-Backend/
├── main.js            # Application entry point & server setup
├── controllers/       # Route handlers (auth, clinical, facilities, maternal, referrals)
├── router/            # Express route definitions
├── middleware/        # Auth, RBAC, validation, and rate-limiting middleware
├── services/          # Business logic, CDSS, notifications, external integrations
├── prisma/            # Prisma schema and database migrations
├── validators/        # Zod request validation schemas
├── util/              # Shared helper utilities
├── scripts/           # Database maintenance & seeding scripts
└── data/              # Static reference data
```

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

   (`postinstall` automatically runs `prisma generate`.)

2. **Configure environment variables**

   Create a `.env` file in `BirthMonitoring-Backend/` with your database connection string (`DATABASE_URL`), JWT secret, Supabase/Firebase credentials, and Resend API key.

3. **Run the development server**

   ```bash
   npm run dev
   ```

   Or start in production mode:

   ```bash
   npm start
   ```

## Available Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start server with `nodemon` auto-reload |
| `npm start` | Start production server (`node main.js`) |
| `npm run build` | Generate Prisma Client (`prisma generate`) |
| `npm run clean:db` | Run database cleanup script (`scripts/clean-db.js`) |
| `npm run seed:realistic` | Seed realistic sample data (`scripts/seed-realistic-data.js`) |
| `npm run delete:mothers` | Remove all mother records (`scripts/delete-all-mothers.js`) |
