# @adb-connect/core

Node/TypeScript engine for wireless debugging through the locally installed `adb`. The VS Code
extension uses it as a library; it also ships a small JSON CLI.

## Library

```ts
import { AdbEngine } from '@adb-connect/core';

const engine = await AdbEngine.create(); // throws AdbError if adb is missing or not recognised
engine.tracker.on('devices', devices => console.log(devices));
engine.start();
// …
engine.dispose();
```

- `AdbEngine` — wires everything below together
- `AdbClient` — `devices`, `mdnsServices`, `pair`, `pairWithCode`, `connect`, `disconnect`; runs adb
  without a shell, with timeouts and bounded output, and redacts pairing secrets
- `DeviceTracker` — live device list from `adb track-devices`
- `MdnsBrowser` — discovery through adb and the OS resolver (`dns-sd` on macOS, `avahi-browse` on Linux)
- `ConnectionManager` — remembered devices and the auto-reconnect policy; pass a `KnownDeviceStore`
  as `store` to persist them
- `QrPairingSession`, `pairWithCode` — QR and six-digit code pairing
- `parseDevices`, `parseMdns`, `validEndpoint`, `validPairingCode` — pure helpers

Pairing needs Android SDK Platform-Tools 31 or newer.

## CLI

`node dist/src/cli.js [--adb PATH] [--verbose] <command>`

Prints one JSON object per line on stdout; prompts, the QR code and logs go to stderr.

| Command | Purpose |
| --- | --- |
| `status` (default) | adb info and devices |
| `version` | adb info |
| `devices` | device list |
| `discover [--wait S]` | mDNS services |
| `connect <host:port>` | connect a device |
| `disconnect <serial>` | disconnect a device |
| `pair [host:port]` | six-digit code pairing; finds the phone if no address is given |
| `qr [--timeout S] [--html FILE]` | QR pairing |
| `track` | stream device list changes until interrupted |

`pair` prompts for the code, or reads it from `ADB_CONNECT_PAIR_CODE` or stdin.

## Build and test

- `npm run build`
- `npm test`
