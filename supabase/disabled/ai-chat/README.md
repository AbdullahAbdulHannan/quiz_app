# AI chat (paused)

AI chat is switched off for now. Everything built for it is kept here, commented out, so it can be switched back on:

- `ai_chat.sql`: tables, plans and functions (all commented)
- `ai-chat/index.ts`: the Groq Edge Function (all commented)
- `app/src/disabled/`: the chat screen, plans screen and checkout branch (all commented)

To enable: uncomment, run the SQL as a new migration, deploy the function with `GROQ_API_KEY`, then follow the
`ENABLE AI CHAT` notes in `app/src/disabled/README.md`.
