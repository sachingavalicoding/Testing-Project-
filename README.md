# Stock IQ: idea scanner for Indian shares (paper only)

Stock IQ scans the **Nifty 100** shares and gives **well-defined trade ideas**: intraday (same day) and swing (held up to 10 trading days).
Every idea has an **entry, stop and target**, the **reasons in plain words**, the **news / catalyst** behind it, and a **score out of 100**, so the
single best idea is clear. Every idea is then **taken on paper automatically** and followed to the end, and the app shows plainly whether
the ideas are **winning or losing**: win rate, net profit after all charges, and results per setup.

**This app never places real orders.** It has no order code: it only reads prices and history from Upstox.

> **Ideas, not promises.** No scanner knows the future. Many good-looking ideas still hit their stop. Judge the paper results after
> at least 30 to 50 closed trades before trusting any setup.

## What it does
**Ideas tab**
- **Best idea now**: the highest-scored idea that is still waiting for its entry, if it scores at least the "best idea" minimum (65 by default). If none does, it says **"No strong idea right now"**.
- **Intraday ideas** (09:30 to 14:30, checked every minute, out by 15:15), long and short:
  - Opening range breakout / breakdown (the 09:15-09:30 high or low)
  - VWAP pullback in an uptrend / VWAP rejection in a downtrend
  - Yesterday's high breakout / yesterday's low breakdown
- **Swing ideas** (long only, delivery, checked on the daily charts after the close, at most 10 trading days):
  - 20-day high breakout on volume in an uptrend
  - Pullback to the 20-day average in an uptrend, then a green day
- Each idea: entry (a trigger price: buy above / sell below), stop (under the structure, 1 to 2 ATR), target at 2R, reward to risk,
  paper size, the loss at the stop and the gain at the target **after Upstox charges**, the reasons, the news headlines with links and the
  kind of catalyst (results, order win, upgrade, block deal...), "the idea is wrong if", and a chart with the three lines.
- **Score out of 100**: chart 75 (trend 25, volume 20, strength against the market 15, plan quality 15; swing: trend 30, volume/setup 15,
  strength 15, plan 15), news 15, and that setup's own paper record 10 (neutral until it has 8 closed paper trades).
- Filters: no longs when the market (median Nifty 100 share) is down more than 0.8%, no shorts when it is up more than 0.8%, no chasing
  shares already 3.5% up/down, a long is dropped on clearly bad news (a short on clearly good news), a swing idea is dropped on fresh
  results news (a gap could jump the stop), and an idea is dropped when charges would eat the reward.

**Paper trading (automatic)**
- Every idea is taken on paper by itself with the same risk (₹ lost at the stop, charges included), so results compare fairly.
- Entry: when the live price trades through the entry. A jump of more than half the risk past the entry is **not chased** ("missed").
  An idea that reaches its stop before the entry, or is not triggered in time (intraday 14:30, swing 3 trading days), **lapses**.
- Exit: the target fills at the target (like a limit order); the stop fills at the live price (so a gap through the stop costs more,
  as in real life); intraday trades close at 15:15; swing trades close on their 10th trading day at 15:20.
- All Upstox charges are taken off (intraday and delivery rates, from upstox.com/brokerage-charges).

**Paper results tab**
- A plain verdict ("too early to judge" under 30 trades, then "doing well" or "not doing well" on paper).
- Closed trades, win rate, net P&L after charges, profit factor, average result in R, worst fall, running total chart.
- Results for **every idea** or **only the #1 ideas**, intraday vs swing, per setup, day by day, open trades live, and a CSV download.

**Settings**: paper capital, risk per intraday idea and per swing idea, intraday leverage, minimum scores, shorts on/off, auto paper on/off. Activity log.

With `FEED=mock` the app runs on made-up demo prices; demo ideas and results are kept apart from real ones.

## Run it on your phone (Termux)
The app is a small server plus a web app. On the phone the server runs inside Termux and you use the app in Chrome, which can install it to the home screen like a normal app.

1. Install **Termux** from F-Droid (the Play Store version is old). Optional: also **Termux:Boot** (starts the app after a restart) and **Termux:API**.
2. In Termux:
   ```bash
   pkg install -y git
   git clone https://github.com/sachingavalicoding/Testing-Project-.git stock-iq
   cd stock-iq
   bash termux/setup.sh      # installs Node and the server, makes .env
   nano .env                 # set APP_PASSWORD, and FEED / Upstox keys (see below)
   bash termux/start.sh      # runs it, restarts it if it stops, keeps the phone awake
   ```
3. Open **http://localhost:8080** in Chrome on the phone, log in, then menu **Add to Home screen**. It opens full screen with its own icon.
4. Keep Termux alive: Android Settings > Apps > Termux > Battery > **Unrestricted**, and leave the notification Termux shows ("wake lock held") alone.
5. Update later: `cd stock-iq && git pull && npm install -w server --omit=dev && bash termux/start.sh`.

The phone gets the finished web app from the `app-build/` folder, so it never has to build it. If you change the web app on a computer, run `npm run build:mobile` and commit `app-build/`.

## Run it on a computer
Needs **Node 22.13 or newer** (uses Node's built-in SQLite, nothing to compile).

```bash
cp .env.example .env        # fill your Upstox API key/secret
npm install
npm run build               # builds the web app
npm start                   # server + app on http://localhost:8080
```
- With `FEED=mock` you get fake prices: good for trying the app any time.
- With `FEED=upstox`, open the app and tap **Login to Upstox** (once per day; Upstox tokens expire every night).
  In the Upstox developer app, the Redirect URL must be exactly the same as `UPSTOX_REDIRECT_URI`. The server answers on `/api/auth/upstox/callback` and on `/upstox/callback`, and `PORT` must match the port in that address (for `http://localhost:5000/upstox/callback` set `PORT=5000`).

## Deploy it to a server
The app needs a **always-on Node server with a disk** (it keeps ideas and paper trades in SQLite and streams prices), so use a small VPS or a container host. Static hosts such as Vercel or Netlify do not fit.

**Set `APP_PASSWORD` first.** Without it anyone who finds the address can see and change your settings. With it, the whole API needs the login cookie. Use HTTPS, so the password is not sent in the clear.

**Free option:** Oracle Cloud Always Free server in Mumbai, set up with one command. Simple steps: [deploy/FREE-HOSTING.md](deploy/FREE-HOSTING.md).

Good choices: a small VPS in **Mumbai** (AWS Lightsail, DigitalOcean, Hetzner, Oracle free tier). Lowest delay to the market.

**Option A: plain Linux server (systemd + Caddy)**
```bash
sudo apt install -y nodejs git     # Node 22.13+ (use NodeSource if apt has an older one)
sudo git clone https://github.com/sachingavalicoding/Testing-Project-.git /opt/stock-iq
cd /opt/stock-iq && sudo cp .env.example .env && sudo nano .env
sudo npm install -w server --omit=dev
sudo cp deploy/stock-iq.service /etc/systemd/system/ && sudo systemctl enable --now stock-iq
# HTTPS with a free certificate: install Caddy, put deploy/Caddyfile at /etc/caddy/Caddyfile with your domain, reload it
```
**Option B: Docker**
```bash
docker build -t stock-iq .
docker run -d --name stock-iq --restart always -p 8080:8080 -v stock-iq-data:/data --env-file .env stock-iq
```
Set the Upstox redirect URL in .env and in the Upstox developer app to your HTTPS address (for example `https://stock.example.com/api/auth/upstox/callback`).

Development: `npm run dev:server` and `npm run dev:client` (Vite on port 5180, proxies `/api`).

## Tests
```bash
npm test
```
Covers charges (intraday and delivery), the intraday and swing setups, scoring and sizing, the paper tracker (fills, stops, targets,
no chasing, lapses, square-off, 10-day swing exit, shorts), the results maths, the scanner end to end, login, and the Upstox client.

## Code map
- `server/src/ideas/` the setups (`intraday.ts`, `swing.ts`), scoring and sizing (`finalize.ts`), and the scanner service that runs them.
- `server/src/paper/` the paper tracker (entries and exits) and the results maths.
- `server/src/market/` price feeds (Upstox / demo), live price and candle store, India time helpers.
- `server/src/news/` headlines from Google News (free, no key) with a mood score and the catalyst kind.
- `server/src/broker/` Upstox client (login and market data only, paced, retries 429).
- `server/src/lib/` indicators, charges, tick size.
- `client/src/` the web app (Ideas, Paper results, Settings).
