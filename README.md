# AfterHours Watch Party

A starter watch-party website with private room codes, synchronized play/pause/seek for direct video URLs, and room chat.

## Requirements
- Node.js 18 or newer
- Internet connection for npm install

## Run locally
1. Extract the ZIP.
2. Open a terminal in the extracted `watch-party` folder.
3. Run `npm install`
4. Run `npm start`
5. Open `http://localhost:3000` in your browser.

To test with friends on the same Wi-Fi, they can open `http://YOUR-COMPUTER-LAN-IP:3000` if your firewall allows it. For friends in other locations, deploy the app to a Node.js hosting provider and use its HTTPS address.

## Supported movie sources
This starter supports direct video URLs that the browser can play, typically MP4 or WebM. A normal page URL from a streaming/movie website usually cannot be played directly. Many sites block embedding or require their own login/player. Do not bypass those restrictions or share copyrighted movies without permission.

## Important prototype limitations
- Anyone who knows the room code can join; this is not password-protected.
- Room state is kept in server memory and resets when the server restarts.
- Playback sync is best-effort and can vary with network speed and buffering.
- This starter does not proxy, download, or host movie files.
- For a public launch, add room passwords, rate limits, HTTPS hosting, moderation controls, and stronger input validation.
