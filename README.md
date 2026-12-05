# PocketDeck

Turn your iPhone or iPad into a control deck for your Windows PC. PocketDeck runs on your own network, with no database and no account of its own. Nothing needs to be installed from the App Store.

> This is an early version. Behaviour can differ between PCs, so please report problems in the Issues tab.

## Features

- Adjustable button grid with pages, large keys, pictures, looping GIFs and page backgrounds
- Open apps, files and websites, hotkeys, text and media controls
- Soundboard with a volume per sound, optional virtual microphone
- Volume mixer for individual apps
- System-wide microphone mute for all apps
- Animated digital clock keys with timezone support
- Frosted glass design that follows your light or dark mode
- Clips: save the last 15 seconds to 5 minutes of your screen and sound with one button
- Drag to reorder pages and move keys between them
- Discord: mute, deafen, voice channels, camera and screen share (see limits below)
- OBS: scenes, recording, streaming and sources
- System monitor: CPU, RAM, NVIDIA GPU usage and temperature, network speed, ping, disk space
- Process manager, window manager, clipboard history, quick search
- Screenshots and power controls
- Macros with keyboard, mouse, waits, conditions and repeats
- Automations: app opened or closed, system limits, schedules, reminders and startup actions

## Requirements

| What | Needed for |
|---|---|
| Windows 10 or 11 (64-bit) | The PC app |
| iPhone or iPad with Safari | The deck |
| Both on the same home network | Connecting |
| [Node.js](https://nodejs.org) LTS | Running or building from source |
| NVIDIA graphics card (optional) | GPU values |
| [VB-CABLE](https://vb-audio.com/Cable/) (optional) | Sounds through your microphone |

## Installation

### 1. Download the code

Click **Code > Download ZIP** and extract it, or use Git:

```powershell
git clone https://github.com/skibidihhdev/PocketDeck.git
```

### 2. Add VB-CABLE (optional, do this before building)

1. Download the standard VB-CABLE package from [vb-audio.com/Cable](https://vb-audio.com/Cable/).
2. Create the folder `vendor\vbcable` inside the project.
3. Extract **all** files from the package into it, so that `VBCABLE_Setup_x64.exe` is directly inside.

VB-CABLE is donationware by VB-Audio and is not part of this repository. If you share an installer that contains it, follow [VB-Audio's licensing terms](https://vb-audio.com/Services/licensing.htm).

### 3. Install and run

Open PowerShell in the folder that contains `package.json`:

```powershell
npm install
npm start
```

### 4. Build an installer

```powershell
npm run build
```

Run `PocketDeck Setup 0.4.0.exe` from the `dist` folder. The installer is not code-signed, so Windows may show a warning. If you built it yourself, choose **More info > Run anyway**.

### 5. Allow it through the firewall

When Windows asks, tick **Private networks** and choose **Allow**. Do not choose Cancel, as that can create a blocking rule. Your home network should be set to **Private** in Windows network settings.

## Connect your iPhone or iPad

1. Open the **Connect** tab on your PC.
2. Scan the QR code with your device.
3. In Safari, tap **Share > Add to Home Screen**.
4. Open PocketDeck from the new icon and enter the PIN shown on your PC.

To keep the screen on, set **Settings > Display & Brightness > Auto-Lock** to **Never** and keep the device charging.

## Optional setup

### Virtual microphone

1. Use **Settings > PocketDeck microphone > Set up microphone**, or accept the prompt in the installer.
2. Restart your PC.
3. In PocketDeck, choose your real microphone so your voice is mixed with the sounds.
4. In Discord or your game, choose **CABLE Output** as the microphone.

PocketDeck must stay running for others to hear you through this microphone.

### Discord

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications).
2. Under **OAuth2**, add the redirect `http://localhost` and save.
3. Copy the Client ID and Client Secret into **PocketDeck > Settings > Discord**.
4. Click **Connect and test** and accept the request in the Discord desktop app.

Discord restricts this kind of access, and screen share and camera control rely on commands that are not officially documented. They may not work for every account. Hotkey buttons combined with Discord keybinds are an alternative for mute and deafen.

### OBS

In OBS, open **Tools > WebSocket Server Settings**, enable the server, and enter the port and password in PocketDeck's settings.

## Troubleshooting

Start with **Settings > Test system features**.

### The iPad cannot connect

- Keep PocketDeck running and use `http://`, not `https://`.
- Check that both devices are on the same network, not a guest network. Turn off VPNs.
- If the **Connect** tab offers several addresses, try each one.
- Check your router for **AP isolation** or **client isolation**.
- Remove blocking firewall rules and allow the port. Run PowerShell as administrator, only on a network you trust:

```powershell
Get-NetFirewallRule -Direction Inbound -Action Block | Where-Object DisplayName -match 'electron|pocketdeck' | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName "PocketDeck" -Direction Inbound -Protocol TCP -LocalPort 8765 -Action Allow -Profile Private
Get-NetConnectionProfile
```

To set a trusted network to Private, use the `InterfaceIndex` from the last command:

```powershell
Set-NetConnectionProfile -InterfaceIndex NUMBER -NetworkCategory Private
```

### `npm error Missing script: "build"`

You are in the wrong folder. Run `dir` and make sure you see this project's `package.json`.

### Build fails with `Can't open output file`

An old installer or build file is probably locked. Quit PocketDeck, close any setup window, then run:

```powershell
Remove-Item .\dist -Recurse -Force
npm run build
```

If a file is in use, restart your PC. You can also build into another folder:

```powershell
npx electron-builder --win --config.directories.output="$env:USERPROFILE\PocketDeckBuild"
```

Also check your antivirus history for blocked files.

### `Port 8765 is already in use`

Another program or a second copy of PocketDeck uses the port. Check with:

```powershell
Get-NetTCPConnection -LocalPort 8765 -State Listen | Select-Object OwningProcess
```

### Ping shows N/A

Change **Settings > System monitor > Ping target** to `8.8.8.8` or `google.com`. Some networks block certain targets.

### GPU values show N/A

Only NVIDIA cards are supported. Update your driver and check that `nvidia-smi` works in PowerShell.

### Hotkeys or macros do nothing in a game

If the game runs as administrator, PocketDeck may need to as well. Some games block or ban simulated input.

### Sounds are not heard by others

- Restart your PC after installing VB-CABLE.
- Select **CABLE Output** as the microphone in the other app.
- Turn off noise suppression there if sounds are cut off.
- Turn off "Listen to this device" in Windows if your voice is doubled.

### The microphone stays muted

The mute is a Windows setting and stays after PocketDeck closes. Press the key again, or unmute in **Settings > System > Sound**.

### Clips are not saved

Open the **Clips** tab to see whether PocketDeck is recording and why not. Clips go to `Videos\PocketDeck` unless you pick another folder. If a game shows up black, run it in borderless fullscreen.

### Games run slower while PocketDeck is open

Recording runs all the time while clipping is on. Lower the resolution, frame rate or quality in the **Clips** tab, or turn clipping off.

### An app is missing from the volume mixer

It appears after it has played sound.

### Close does not quit an app

Some apps only minimize to the tray. Use **Force close**, which loses unsaved work.

### Discord does not connect

Check that the Discord desktop app is running, the redirect is exactly `http://localhost`, and the ID and secret are correct. If authorization is refused, check **App Testers** in the Developer Portal.

### An automation does not run

Check that it is ticked as enabled and that PocketDeck is running. Use process names such as `discord`. Timed events can be missed while the PC sleeps.

### A macro will not stop

Press **Ctrl+Alt+F12**, or choose **Stop macros** in the tray menu.

## Updating

Quit PocketDeck, download the new code, then run `npm install` and `npm run build` again. Install the new setup file over the old one.

## Your data

Settings, sounds and pictures are stored in `%APPDATA%\PocketDeck`. Screenshots are saved in `Pictures\PocketDeck`.

## Security

- The connection between your PC and device is **not encrypted**. Use PocketDeck only on networks you trust, and never forward its port to the internet.
- A paired device can control your PC. Remove devices you no longer use in the **Connect** tab.
- The Discord secret and OBS password are stored unencrypted in `%APPDATA%\PocketDeck\config.json`. Never share that file.
- Clipboard history is off by default. When on, it can contain passwords.
- Automations run without asking for confirmation.
