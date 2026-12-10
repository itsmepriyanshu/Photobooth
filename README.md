# Together Photobooth

A two-person photobooth built with React, TypeScript, and Vite.

## Run locally

```sh
npm install
npm run dev
```

## Make a shared photo strip

1. Create a room and wait for its invite link to become ready.
2. Share the link with one person. Opening it takes them directly to the room.
3. Both people enter their names, allow camera and microphone access, then join the booth.
4. Choose an effect pack. Pressing Capture on either side starts the countdown for both cameras.
5. Scroll the pose rail horizontally to review each pair. The final strip keeps your photos and your friend's photos in separate columns.

Room connections use PeerJS for signaling and WebRTC for peer-to-peer media and photo sync. Anyone with an invite link can join, so only share it with someone you trust. Camera and microphone access require HTTPS or localhost.

Available capture looks include Natural, Golden hour, Soft glow, Vintage film, Classic noir, and Rose glow. The selected look is applied to each captured photo.

## Build

```sh
npm run build
npm run lint
```
