# Soft Morning Café

The game, its anonymous play counter and a private dashboard, ready for Cloudflare Workers (free plan is enough to start).

## Put it online
1. On github.com, create a **private** repository called `soft-morning-cafe`. Choose **uploading an existing file**, then drag in everything inside this folder (not the folder itself). Commit.
2. On dash.cloudflare.com, open **Workers & Pages**, choose **Create**, then **Import a repository**. Connect GitHub and pick `soft-morning-cafe`.
3. Keep the name `soft-morning-cafe`, leave the build command empty, keep the deploy command `npx wrangler deploy`, and deploy. Cloudflare shows your link, ending in `workers.dev`.
4. In the project, open **Settings**, then **Variables and Secrets**. Add a **Secret** named `DASH_PASSWORD` with a long password only you know. Deploy.

Game: your link. Dashboard: your link + `/dashboard`.

## Before sharing widely
- In `public/privacy.html`, add your contact email.
- On the dashboard, press "Don't count my own plays" in each browser you test with.

## Your own web address
In the Cloudflare project: **Settings**, **Domains & Routes**, **Add**, **Custom domain**.
