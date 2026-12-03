# Geese Off Leash!

A browser playtest of a 2–4 player tabletop game set on a fictionalized University of Waterloo campus board. Players take turns moving, clash on occupied squares, and collect blocks from five landmark towers.

[Open the hosted playtest](https://geese-off-leash.samohtliu.workers.dev). It supports both solo play and multiplayer invites.

New rooms use two shared crossings that connect three routes through the center of campus. The four outer towers sit along the north and south routes.
The north spur and south bypass give every shove distance a route to a non-landmark space.
The SLC bypass also connects to the southwest approach so longer moves can continue out of the loop.

Choose **Play vs CPU** on the opening screen for a solo match with one to three CPU opponents. Each CPU follows the same dice, movement, and roll-off rules.
Select **2v2 teams** to host a four-player room or play with one CPU teammate against two CPUs. Joining in alternating order puts the first and third players on Team 1 and the second and fourth on Team 2.
Solo matches run in the browser. The standalone HTML works without a server or network connection after download.
Players see the goose and its path while someone picks or undoes steps. Confirming commits the move. CPU players pause before rolling, select their routes space by space, and pause again before confirming.

## Host a playtest on a laptop

1. With Node.js 22 or newer installed, open a terminal in this folder and run `npm start`. The local game opens at `http://127.0.0.1:8787`. There are no packages to install.
2. To invite remote testers, install Cloudflare's `cloudflared` and run `cloudflared tunnel --url http://127.0.0.1:8787` in a second terminal. Open the generated HTTPS URL yourself, choose **Create room**, then select **Copy room link** and send it to the group.
3. After 2–4 people join, select **Start game**. Keep the laptop awake and both processes running during the session. A restarted Quick Tunnel generates a new public URL.

Seats are saved in the browser, so players can refresh or return to the same room link on the same browser. For multiple players on one computer, use separate browser profiles. Room state is saved locally in `.rooms/` and expires after seven days of inactivity. Each seat is linked to its original browser and public origin.

## Build and deploy

Run `npm ci` to install the development tools, then `npm run build:solo` to build a standalone file in `dist/`. Send that file to play against CPUs without hosting. The browser stores solo games locally when storage is available.

Run `npm run dev:cloud` to preview the Cloudflare Worker locally. Run `npm run deploy:cloud` from a signed-in Cloudflare account to serve the browser app and multiplayer API at the same HTTPS origin. Rooms use SQLite-backed Durable Objects with a seven-day inactivity timeout.

## Playtest rules

- Roll a d6 and spend the full result along connected paths, or stop early if your goose enters a dead end. A move cannot visit a space twice. Landing triggers effects.
- On an occupied space, both players roll d6 and see the results together. Both reroll a tie. The winner sends the loser along a connected path for the number the loser rolled. A shove stops early at any starting spot. At a standing landmark, the winner rolls the attack die after the shove, including when the winner was defending. A shove can cause another roll-off.
- Finish your move on the exact space of a standing landmark to attack that turn. On later turns, you may attack again or move away while you remain on a standing landmark. A shove onto an empty landmark lets you attack on your next turn.
- The attack faces are −1, 0, 1, 1, 2, and 3. Positive rolls take blocks from the top. Each upper block is worth 1 point, and the original base is worth 5. Spending a block on −1 deducts its points. Prefer a 1-point block and otherwise slide a 5-point block under the stack. A full stack or empty player inventory makes −1 a miss.
- The center opens once the four outer towers fall. Its 12 blocks are red, blue, red, blue, red, blue, red, blue, red, red, red, red from top to bottom. The eight red and four blue blocks are worth 44 points total. After it falls, the highest score wins. Tied leaders roll a d6 together. The highest roll wins. If the highest roll ties, those players roll again.
- In 2v2, teammates keep their own blocks and combine their scores to determine the winning team. Landing on a teammate still triggers a roll-off. Tied teams roll one d6 per team, represented by the first human on each team or the first CPU if the team has no human.

Run `npm test` to check the rules engine.
