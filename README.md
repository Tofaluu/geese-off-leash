# Geese Off Leash!

A browser playtest of a 2–4 player tabletop game set on a fictionalized University of Waterloo campus board. Players take turns moving, clash on occupied squares, and collect blocks from five landmark towers.

New rooms use two shared crossings that connect three routes through the center of campus. The four outer towers sit along the north and south routes.
The north spur and south bypass give every shove distance a route to a non-landmark space.

Choose **Play vs CPU** on the opening screen for a solo match with one to three CPU opponents. Each CPU follows the same dice, movement, and roll-off rules.
Players see the goose and its path while someone picks or undoes steps. Confirming commits the move. CPU players pause before rolling, select their routes space by space, and pause again before confirming.

## Host a playtest on a laptop

1. With Node.js 22 or newer installed, open a terminal in this folder and run `npm start`. The local game opens at `http://127.0.0.1:8787`. There are no packages to install.
2. To invite remote testers, install Cloudflare's `cloudflared` and run `cloudflared tunnel --url http://127.0.0.1:8787` in a second terminal. Open the generated HTTPS URL yourself, choose **Create room**, then select **Copy room link** and send it to the group.
3. After 2–4 people join, select **Start game**. Keep the laptop awake and both processes running during the session. A restarted Quick Tunnel generates a new public URL.

Seats are saved in the browser, so players can refresh or return to the same room link on the same browser. For multiple players on one computer, use separate browser profiles. Room state is saved locally in `.rooms/` and expires after seven days of inactivity. Each seat is linked to its original browser and public origin.

## Playtest rules

- Roll a d6 and follow the campus paths for exactly that many connected spaces. Junctions offer different routes. A move cannot visit a space twice. Landing triggers effects.
- On an occupied space, both players roll d6 and see the results together. Both reroll a tie. The winner sends the loser along a connected path for the number the loser rolled. A shove stops early at any starting spot. At a standing landmark, the winner rolls the attack die after the shove, including when the winner was defending. A shove can cause another roll-off.
- Finish your move on the exact space of a standing landmark to attack that turn. On later turns, you may attack again or move away while you remain on a standing landmark. A shove onto an empty landmark lets you attack on your next turn.
- The attack faces are −1, 0, 1, 1, 2, and 3. Positive rolls take blocks from the top. Each upper block is worth 1 point, and the original base is worth 5. Spending a block on −1 deducts its points. Prefer a 1-point block and otherwise slide a 5-point block under the stack. A full stack or empty player inventory makes −1 a miss.
- The center opens once the four outer towers fall. It has four 1-point blocks above three 5-point blocks, for 19 points total. After it falls, the highest score wins. Tied leaders share the win.

Run `npm test` to check the rules engine.
