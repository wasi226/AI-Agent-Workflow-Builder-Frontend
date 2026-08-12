# React Workflow Builder Demo

This repository contains a React frontend plus a small backend service for the AI agent workflow builder assignment.

## Structure

- frontend: React app built with Vite
- backend: Express API simulating workflow actions, quota enforcement, and approval gating

## Run locally

1. Start the backend:

   ```bash
   cd backend
   npm install
   npm run dev
   ```

2. Start the frontend:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

3. Open the app at:

   http://localhost:3000

## Notes

- This implementation is built as a React frontend with a lightweight backend simulator to match the assignment logic and show the workflow lifecycle clearly.
- The workflow includes LLM call, conditional branch, HTTP call, and approval gate behavior.
- The app demonstrates organization isolation, viewer restrictions, and approval-based pause/resume flow.
