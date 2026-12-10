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
3. Both people allow camera and microphone access, then join the booth.
4. Choose an effect pack and capture the eight poses.

Room connections use PeerJS for signaling and WebRTC for peer-to-peer media. Anyone with an invite link can join, so only share it with someone you trust. Camera and microphone access require HTTPS or localhost.

Available capture looks include Natural, Golden hour, Soft glow, Vintage film, Classic noir, and Rose glow. The selected look is applied to each captured photo.

## Build

```sh
npm run build
npm run lint
```
