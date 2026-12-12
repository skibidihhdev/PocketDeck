# PocketDeck

Turn your iPhone or iPad into a control deck for your Windows PC. PocketDeck runs on your own network, with no database and no account of its own. Nothing needs to be installed from the App Store.

> This is an early version. Behaviour can differ between PCs, so please report problems in the Issues tab.

## Features

- Toggle keys that remember on/off (own icon and color), hold and double-tap actions, folders and volume/microphone sliders
- Timer keys (countdown, stopwatch with milliseconds, Pomodoro), a weather key and status keys (website up or down, first line of a text file)
- Adjustable button grid with pages, large keys, pictures, looping GIFs and page backgrounds
- Open apps, files and websites, hotkeys, text and media controls
- Soundboard with a volume per sound, optional virtual microphone
- Spotify now playing with play, skip and like
- Twitch and YouTube chat on your iPad
- Clip trimming and automatic clips
- OBS preview and status keys
- Voice effects (deep, high, robot, echo, reverb, radio) and your own saved voices
- Ducking: other apps get quieter while you talk
- Sound packs, adding sounds from a direct link, PC shortcuts for sounds
- Text to speech with Windows voices, from a saved key or typed on the iPad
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
- Backup and restore, and sharing a page or the whole deck as a file
- A page of its own for a game, shown while the game is in front
- Device lock: approve new devices, unlock PIN, Lock button on the PC
- Tells you when a new version is published

## Requirements

| What | Needed for |
|---|---|
| Windows 10 or 11 (64-bit), a Mac with macOS 12 or newer, or Linux (Ubuntu or Mint) | The PC app |
| iPhone or iPad with Safari | The deck |
| Both on the same home network | Connecting |
| [Node.js](https://nodejs.org) LTS | Running or building from source |
| NVIDIA graphics card (optional) | GPU values |
| [VB-CABLE](https://vb-audio.com/Cable/) (optional) | Sounds through your microphone |

## Mac and Linux

The Mac and Linux apps cover the core of PocketDeck: pages and keys, hotkeys and typing, mouse, volume and microphone mute, apps, power, the system monitor, the soundboard, Spotify, chat, OBS, Discord, clips (video), backup, sharing, game pages and device lock.

Not available yet on Mac and Linux: the volume of single apps, moving and resizing windows (Linux can focus and minimize), ducking, text to speech, voice effects and the PocketDeck microphone, and sound from your PC in clips. Holding a key and the middle mouse button or scrolling are not available on a Mac. Media keys on a Mac do not work; use the Spotify key or the volume key.

### Linux (Ubuntu or Mint)

1. Install the `.deb` from the releases page (`sudo apt install ./PocketDeck-1.0.0-linux-amd64.deb`). It installs `xdotool` and `pulseaudio-utils` for you. The `.AppImage` works too, but then run `sudo apt install xdotool pulseaudio-utils` yourself.
2. **Keys, typing and the mouse only work on Xorg, not Wayland.** Linux Mint already uses Xorg. On Ubuntu, log out and choose **Ubuntu on Xorg** with the gear icon on the login screen. Global shortcuts (sound keys, Ctrl+Alt+F12) need Xorg as well.
3. The AppImage may need `chmod +x PocketDeck-*.AppImage`. On Ubuntu 24.04 it may also need `sudo apt install libfuse2t64`.

### Mac

1. Open the `.dmg` and drag PocketDeck into Applications. The app is not signed. If macOS says it cannot be opened or is damaged, run `xattr -cr /Applications/PocketDeck.app` in Terminal, then open it again.
2. In **System Settings > Privacy & Security** allow PocketDeck under **Accessibility** (for keys and typing), **Screen Recording** (for clips and screenshots) and **Automation** (for volume and apps). macOS asks the first time each is used.
3. Optional: `brew install cliclick` to add mouse clicks.

### Building the installers with GitHub

Upload the project to your repository. In **Actions > Build installers > Run workflow** GitHub builds the Windows, Mac and Linux installers and attaches them to the run. To publish them on the releases page, push a tag such as `v1.0.0` (`git tag v1.0.0` then `git push origin v1.0.0`). The update check in PocketDeck looks at that releases page.

To build by hand on each system: `npm run build` (Windows), `npm run build:mac` (Mac) or `npm run build:linux` (Linux). A system can only build for itself.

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

Run `PocketDeck Setup 1.0.0.exe` from the `dist` folder. The installer is not code-signed, so Windows may show a warning. If you built it yourself, choose **More info > Run anyway**.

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

### Voice effects

Set up the virtual microphone first and choose your real microphone. Pick a voice in the **Voice** tab or add a **Voice effect** key. Tick **Hear myself** with headphones to try it.

### Ducking

Turn it on in the **Voice** tab and set **Talking starts at** just above your background noise. Use headphones, or sound from your speakers can trigger it.

### Spotify

Needs Spotify Premium. Create an app at developer.spotify.com/dashboard, add the redirect URI `http://127.0.0.1:8767/spotify`, tick **Web API**, then paste the client ID in the **Stream** tab and press **Connect Spotify**.

### Stream chat

Enter your Twitch channel name in the **Stream** tab. No account or app is needed. For YouTube chat you also need a YouTube Data API key and the link to your live stream. Add a **Stream chat** key and make it larger to read messages on the key.

### Auto clips

Turn on clipping in the **Clips** tab, then choose triggers in the **Stream** tab. Raids and subs come from Twitch chat. Follows need a Twitch developer app (client type **Public**).

### Trimming

In the **Clips** tab, press **Trim** next to a clip. A trimmed copy is saved and the original is kept.

### Backup and sharing

**Settings > Backup** saves everything in one `.pdbackup` file. Passwords, sign-ins, the unlock PIN and paired devices are left out, so after moving to a new PC you pair and sign in again. Restoring replaces your deck; the old settings file is kept as `config.before-restore.json`.

Share one page with **Share this page** (under **Buttons**, with no key selected) or everything with **Share whole deck**. The `.pdshare` file includes pictures and sounds. Importing adds pages and lists the keys that open files, type text or control power before you accept.

### Game pages

Under **Buttons**, with no key selected, enter the game's process name in **Show for a game**.

### Device lock

All three are off at first and are switched on under **Connect > Device lock**.

### New versions

PocketDeck checks the releases on GitHub and shows a button when a newer one is published. It never installs anything itself. Turn it off under **Settings > Updates**.

### OBS keys

Set the OBS connection in **Settings**, then add an **OBS preview and status** key.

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

### Apps stay quiet after ducking

Raise them again in the Windows volume mixer. This should only happen if the PocketDeck helper was force closed while you were talking.

### The microphone stays muted

The mute is a Windows setting and stays after PocketDeck closes. Press the key again, or unmute in **Settings > System > Sound**.

### Clips are not saved

Open the **Clips** tab to see whether PocketDeck is recording and why not. Clips go to `Videos\PocketDeck` unless you pick another folder. If a game shows up black, run it in borderless fullscreen.

### Games run slower while PocketDeck is open

Recording runs all the time while clipping is on. Lower the resolution, frame rate or quality in the **Clips** tab, or turn clipping off.

### An app is missing from the volume mixer

It appears after it has played sound.

### Keys do nothing on Linux

You are probably on Wayland. Log out and choose **Ubuntu on Xorg** (see the Mac and Linux section). Also check that `xdotool` is installed.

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
- The device lock does not encrypt the connection, so the unlock PIN can be read by someone watching your network.
- Shared page files can run things on your PC. Import only files from people you trust.
