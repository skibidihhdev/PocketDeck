$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false

$source = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class DeviceEnumeratorClass { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  void EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection devices);
  void GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
}

[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection {
  void GetCount(out int count);
  void Item(int index, out IMMDevice device);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  void Activate(ref Guid iid, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object result);
  void OpenPropertyStore(int access, out IntPtr store);
  void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}

[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
  void GetAudioSessionControl(IntPtr id, int flags, out IntPtr control);
  void GetSimpleAudioVolume(IntPtr id, int flags, out IntPtr volume);
  void GetSessionEnumerator(out IAudioSessionEnumerator sessions);
}

[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
  void GetCount(out int count);
  void GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
}

[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  void GetState(out int state);
  void GetDisplayName(out IntPtr name);
  void SetDisplayName(IntPtr name, IntPtr context);
  void GetIconPath(out IntPtr path);
  void SetIconPath(IntPtr path, IntPtr context);
  void GetGroupingParam(out Guid group);
  void SetGroupingParam(IntPtr group, IntPtr context);
  void RegisterAudioSessionNotification(IntPtr events);
  void UnregisterAudioSessionNotification(IntPtr events);
  void GetSessionIdentifier(out IntPtr id);
  void GetSessionInstanceIdentifier(out IntPtr id);
  [PreserveSig] int GetProcessId(out uint id);
}

[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume {
  void SetMasterVolume(float level, ref Guid context);
  void GetMasterVolume(out float level);
  void SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
  void GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  void RegisterControlChangeNotify(IntPtr notify);
  void UnregisterControlChangeNotify(IntPtr notify);
  void GetChannelCount(out int count);
  void SetMasterVolumeLevel(float level, ref Guid context);
  void SetMasterVolumeLevelScalar(float level, ref Guid context);
  void GetMasterVolumeLevel(out float level);
  void GetMasterVolumeLevelScalar(out float level);
  void SetChannelVolumeLevel(int channel, float level, ref Guid context);
  void SetChannelVolumeLevelScalar(int channel, float level, ref Guid context);
  void GetChannelVolumeLevel(int channel, out float level);
  void GetChannelVolumeLevelScalar(int channel, out float level);
  void SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
  void GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

public class AudioApp {
  public string name { get; set; }
  public int volume { get; set; }
  public bool mute { get; set; }
}

public static class Mixer {
  class Ducked { public ISimpleAudioVolume Volume; public float Original; public float Lowered; }
  static List<Ducked> ducked = new List<Ducked>();

  public static void Unduck() {
    var restore = new List<Ducked>();
    foreach (var entry in ducked) {
      try {
        float level;
        entry.Volume.GetMasterVolume(out level);
        if (Math.Abs(level - entry.Lowered) < 0.02f) restore.Add(entry);
      } catch (Exception) { }
    }
    Guid context = Guid.Empty;
    foreach (var entry in restore) {
      try { entry.Volume.SetMasterVolume(entry.Original, ref context); } catch (Exception) { }
    }
    ducked.Clear();
  }

  public static void Duck(int keep, string[] except) {
    Unduck();
    var skip = new List<string>(new string[] { "pocketdeck", "electron" });
    foreach (var name in except) skip.Add(name.ToLowerInvariant());
    float share = Math.Max(0, Math.Min(100, keep)) / 100f;
    foreach (var session in Sessions()) {
      if (skip.Contains(session.Key)) continue;
      try {
        float level;
        session.Value.GetMasterVolume(out level);
        ducked.Add(new Ducked { Volume = session.Value, Original = level, Lowered = level * share });
      } catch (Exception) { }
    }
    Guid context = Guid.Empty;
    foreach (var entry in ducked) {
      try { entry.Volume.SetMasterVolume(entry.Lowered, ref context); } catch (Exception) { }
    }
  }

  static IMMDeviceEnumerator Devices() { return (IMMDeviceEnumerator)new DeviceEnumeratorClass(); }

  static object Activate(IMMDevice device, Type type) {
    Guid iid = type.GUID;
    object result;
    device.Activate(ref iid, 23, IntPtr.Zero, out result);
    return result;
  }

  static IAudioEndpointVolume Master() {
    IMMDevice device;
    Devices().GetDefaultAudioEndpoint(0, 1, out device);
    return (IAudioEndpointVolume)Activate(device, typeof(IAudioEndpointVolume));
  }

  static List<KeyValuePair<string, ISimpleAudioVolume>> Sessions() {
    var found = new List<KeyValuePair<string, ISimpleAudioVolume>>();
    IMMDeviceCollection devices;
    Devices().EnumAudioEndpoints(0, 1, out devices);
    int total;
    devices.GetCount(out total);
    for (int d = 0; d < total; d++) {
      IMMDevice device;
      devices.Item(d, out device);
      var manager = (IAudioSessionManager2)Activate(device, typeof(IAudioSessionManager2));
      IAudioSessionEnumerator sessions;
      manager.GetSessionEnumerator(out sessions);
      int count;
      sessions.GetCount(out count);
      for (int i = 0; i < count; i++) {
        object session;
        sessions.GetSession(i, out session);
        uint id;
        ((IAudioSessionControl2)session).GetProcessId(out id);
        if (id == 0) continue;
        try {
          found.Add(new KeyValuePair<string, ISimpleAudioVolume>(Process.GetProcessById((int)id).ProcessName.ToLowerInvariant(), (ISimpleAudioVolume)session));
        } catch (Exception) { }
      }
    }
    return found;
  }

  static float Clamp(float value) { return Math.Max(0f, Math.Min(1f, value)); }

  static bool IsCable(IMMDevice device) {
    string id;
    device.GetId(out id);
    string path = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Capture\\" + id.Substring(id.LastIndexOf('{')) + "\\Properties";
    using (RegistryKey properties = Registry.LocalMachine.OpenSubKey(path)) {
      if (properties == null) return false;
      string name = properties.GetValue("{a45c254e-df1c-4efd-8020-67d146a850e0},2") as string;
      return name != null && name.StartsWith("CABLE", StringComparison.OrdinalIgnoreCase);
    }
  }

  static List<IAudioEndpointVolume> Microphones(bool voiceOnly) {
    var found = new List<IAudioEndpointVolume>();
    IMMDeviceCollection devices;
    Devices().EnumAudioEndpoints(1, 1, out devices);
    int total;
    devices.GetCount(out total);
    for (int d = 0; d < total; d++) {
      IMMDevice device;
      devices.Item(d, out device);
      if (voiceOnly && IsCable(device)) continue;
      found.Add((IAudioEndpointVolume)Activate(device, typeof(IAudioEndpointVolume)));
    }
    return found;
  }

  static bool AllMuted(List<IAudioEndpointVolume> microphones) {
    foreach (var microphone in microphones) {
      bool mute;
      microphone.GetMute(out mute);
      if (!mute) return false;
    }
    return microphones.Count > 0;
  }

  public static bool Muted(bool voiceOnly) { return AllMuted(Microphones(voiceOnly)); }

  public static bool SetMicrophones(string mode, bool voiceOnly) {
    var microphones = Microphones(voiceOnly);
    if (microphones.Count == 0) throw new Exception("No microphone was found");
    bool target = mode == "toggle" ? !AllMuted(microphones) : mode == "on";
    Guid context = Guid.Empty;
    foreach (var microphone in microphones) microphone.SetMute(target, ref context);
    return target;
  }

  public static int MicLevel() {
    var microphones = Microphones(true);
    if (microphones.Count == 0) return -1;
    float level;
    microphones[0].GetMasterVolumeLevelScalar(out level);
    return (int)Math.Round(level * 100);
  }

  public static void SetMicLevel(int volume) {
    var microphones = Microphones(true);
    if (microphones.Count == 0) throw new Exception("No microphone was found");
    Guid context = Guid.Empty;
    float scalar = Math.Max(0, Math.Min(100, volume)) / 100f;
    foreach (var microphone in microphones) microphone.SetMasterVolumeLevelScalar(scalar, ref context);
  }

  public static AudioApp[] List() {
    var apps = new List<AudioApp>();
    var master = Master();
    float level;
    bool mute;
    master.GetMasterVolumeLevelScalar(out level);
    master.GetMute(out mute);
    apps.Add(new AudioApp { name = "master", volume = (int)Math.Round(level * 100), mute = mute });
    var seen = new List<string>();
    foreach (var session in Sessions()) {
      if (seen.Contains(session.Key)) continue;
      seen.Add(session.Key);
      session.Value.GetMasterVolume(out level);
      session.Value.GetMute(out mute);
      apps.Add(new AudioApp { name = session.Key, volume = (int)Math.Round(level * 100), mute = mute });
    }
    return apps.ToArray();
  }

  public static void Set(string name, int volume, int delta, string mute) {
    Guid context = Guid.Empty;
    float level;
    bool muted;
    if (name == "master") {
      var master = Master();
      if (volume >= 0) master.SetMasterVolumeLevelScalar(Clamp(volume / 100f), ref context);
      if (delta != 0) {
        master.GetMasterVolumeLevelScalar(out level);
        master.SetMasterVolumeLevelScalar(Clamp(level + delta / 100f), ref context);
      }
      if (mute != "") {
        master.GetMute(out muted);
        master.SetMute(mute == "toggle" ? !muted : mute == "on", ref context);
      }
      return;
    }
    var matches = Sessions().FindAll(s => s.Key == name);
    if (matches.Count == 0) throw new Exception(name + " is not playing audio");
    matches[0].Value.GetMute(out muted);
    bool target = mute == "toggle" ? !muted : mute == "on";
    foreach (var session in matches) {
      if (volume >= 0) session.Value.SetMasterVolume(Clamp(volume / 100f), ref context);
      if (delta != 0) {
        session.Value.GetMasterVolume(out level);
        session.Value.SetMasterVolume(Clamp(level + delta / 100f), ref context);
      }
      if (mute != "") session.Value.SetMute(target, ref context);
    }
  }
}
"@

$windowSource = @"
using System;
using System.Runtime.InteropServices;

public static class DeckWindows {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int Size; public RECT Monitor; public RECT Work; public uint Flags; }

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, System.Text.StringBuilder name, int count);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out RECT rect, int size);

  public static void Prepare() { SetProcessDPIAware(); }

  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);

  public static int FrontProcess() {
    IntPtr window = GetForegroundWindow();
    uint process = 0;
    if (window != IntPtr.Zero) GetWindowThreadProcessId(window, out process);
    return (int)process;
  }

  public static IntPtr Active() {
    IntPtr window = GetForegroundWindow();
    var name = new System.Text.StringBuilder(64);
    if (window != IntPtr.Zero) GetClassName(window, name, 64);
    string kind = name.ToString();
    if (window == IntPtr.Zero || kind == "Progman" || kind == "WorkerW" || kind == "Shell_TrayWnd") throw new Exception("No window is active");
    return window;
  }

  public static void Show(IntPtr window, int command) { ShowWindow(window, command); }

  public static void Focus(IntPtr window) {
    if (IsIconic(window)) ShowWindow(window, 9);
    keybd_event(18, 0, 0, UIntPtr.Zero);
    SetForegroundWindow(window);
    keybd_event(18, 0, 2, UIntPtr.Zero);
  }

  public static void Place(IntPtr window, double x, double y, double width, double height) {
    ShowWindow(window, 9);
    var info = new MONITORINFO();
    info.Size = Marshal.SizeOf(typeof(MONITORINFO));
    GetMonitorInfo(MonitorFromWindow(window, 2), ref info);
    int areaWidth = info.Work.Right - info.Work.Left;
    int areaHeight = info.Work.Bottom - info.Work.Top;
    RECT outer;
    RECT inner;
    GetWindowRect(window, out outer);
    if (DwmGetWindowAttribute(window, 9, out inner, Marshal.SizeOf(typeof(RECT))) != 0) inner = outer;
    int left = info.Work.Left + (int)Math.Round(areaWidth * x) - (inner.Left - outer.Left);
    int top = info.Work.Top + (int)Math.Round(areaHeight * y) - (inner.Top - outer.Top);
    int w = (int)Math.Round(areaWidth * width) + (inner.Left - outer.Left) + (outer.Right - inner.Right);
    int h = (int)Math.Round(areaHeight * height) + (inner.Top - outer.Top) + (outer.Bottom - inner.Bottom);
    if (!SetWindowPos(window, IntPtr.Zero, left, top, w, h, 4)) throw new Exception("Windows refused, the app may run as administrator");
  }
}
"@

$windowsReady = $false
function Initialize-Windows {
  if (-not $script:windowsReady) {
    Add-Type -TypeDefinition $script:windowSource
    [DeckWindows]::Prepare()
    $script:windowsReady = $true
  }
}

function Get-App([string]$name) {
  @(Get-Process -Name $name -ErrorAction SilentlyContinue)
}

function Get-AppWindow([string]$name) {
  $found = Get-App $name | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if (-not $found) { throw "$name has no open window" }
  $found.MainWindowHandle
}

function Get-OpenApps {
  Get-Process | Group-Object ProcessName | ForEach-Object {
    $main = $_.Group | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($main) {
      @{ name = $_.Name.ToLowerInvariant(); title = [string]$main.MainWindowTitle; memory = [long]($_.Group | Measure-Object WorkingSet64 -Sum).Sum }
    }
  }
}

function Set-DeckWindow($options) {
  Initialize-Windows
  if ($options.name) { $window = Get-AppWindow $options.name } else { $window = [DeckWindows]::Active() }
  switch ($options.mode) {
    'focus' { [DeckWindows]::Focus($window) }
    'maximize' { [DeckWindows]::Show($window, 3) }
    'minimize' { [DeckWindows]::Show($window, 6) }
    'restore' { [DeckWindows]::Show($window, 9) }
    'place' { [DeckWindows]::Place($window, $options.x, $options.y, $options.width, $options.height) }
    default { throw 'Unknown window command' }
  }
}

$ready = $false
function Initialize-Mixer {
  if (-not $script:ready) {
    Add-Type -TypeDefinition $script:source
    $script:ready = $true
  }
}

function Get-Synthesizer {
  Add-Type -AssemblyName System.Speech
  New-Object System.Speech.Synthesis.SpeechSynthesizer
}

function Get-Voices {
  $synthesizer = Get-Synthesizer
  try { @($synthesizer.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name }) }
  finally { $synthesizer.Dispose() }
}

function Save-Speech($options) {
  $synthesizer = Get-Synthesizer
  try {
    if ($options.voice) { try { $synthesizer.SelectVoice([string]$options.voice) } catch { } }
    $synthesizer.Rate = [int]$options.rate
    $synthesizer.SetOutputToWaveFile([string]$options.path)
    $synthesizer.Speak([string]$options.text)
  } finally { $synthesizer.Dispose() }
}

function Get-Traffic {
  $received = [long]0
  $sent = [long]0
  foreach ($adapter in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($adapter.OperationalStatus -ne 'Up' -or $adapter.GetIPProperties().GatewayAddresses.Count -eq 0) { continue }
    $statistics = $adapter.GetIPStatistics()
    $received += $statistics.BytesReceived
    $sent += $statistics.BytesSent
  }
  @{ received = $received; sent = $sent }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $request = $null
  try {
    $request = $line | ConvertFrom-Json
    $data = $null
    switch ($request.command) {
      'traffic' { $data = Get-Traffic }
      'audioList' { Initialize-Mixer; $data = @([Mixer]::List()) }
      'audioSet' {
        Initialize-Mixer
        [Mixer]::Set([string]$request.args.name, [int]$request.args.volume, [int]$request.args.delta, [string]$request.args.mute)
      }
      'duck' {
        if ($request.args.on) {
          Initialize-Mixer
          [Mixer]::Duck([int]$request.args.keep, [string[]]@($request.args.except | Where-Object { $_ }))
        } elseif ($script:ready) { [Mixer]::Unduck() }
        else { Initialize-Mixer }
      }
      'voices' { $data = @(Get-Voices) }
      'speak' { Save-Speech $request.args }
      'micState' { Initialize-Mixer; $data = @{ all = [Mixer]::Muted($false); voice = [Mixer]::Muted($true) } }
      'micLevel' { Initialize-Mixer; $data = [Mixer]::MicLevel() }
      'micLevelSet' { Initialize-Mixer; [Mixer]::SetMicLevel([int]$request.args.volume) }
      'micSet' { Initialize-Mixer; $data = [Mixer]::SetMicrophones([string]$request.args.mode, [bool]$request.args.voice) }
      'processes' { $data = @(Get-OpenApps) }
      'running' { $data = @($request.args.names | Where-Object { (Get-App $_).Count -gt 0 }) }
      'close' {
        $open = @(Get-App $request.args.name | Where-Object { $_.MainWindowHandle -ne 0 })
        if ($open.Count -eq 0) { throw "$($request.args.name) has no open window, use force close" }
        foreach ($process in $open) { [void]$process.CloseMainWindow() }
      }
      'kill' {
        $all = Get-App $request.args.name
        if ($all.Count -eq 0) { throw "$($request.args.name) is not running" }
        $all | Stop-Process -Force
      }
      'window' { Set-DeckWindow $request.args }
      'windowCheck' { Initialize-Windows }
      'front' {
        Initialize-Windows
        $front = [DeckWindows]::FrontProcess()
        if ($front) { $data = (Get-Process -Id $front).ProcessName.ToLowerInvariant() }
      }
      'sleep' {
        Add-Type -AssemblyName System.Windows.Forms
        [void][Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)
      }
      default { throw 'Unknown command' }
    }
    $response = @{ id = $request.id; ok = $true; data = $data }
  } catch {
    $response = @{ id = $request.id; ok = $false; error = $_.Exception.GetBaseException().Message }
  }
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $response -Compress -Depth 5))
}

if ($script:ready) { [Mixer]::Unduck() }
