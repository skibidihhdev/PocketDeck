Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class Keys {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [DllImport("user32.dll")] static extern uint SendInput(uint count, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  public static void Prepare() { SetProcessDPIAware(); }
  public static void Move(int x, int y) { SetCursorPos(x, y); }
  public static void Mouse(uint flags, int amount) {
    var input = new INPUT[1];
    input[0].type = 0;
    input[0].u.mi.flags = flags;
    input[0].u.mi.data = unchecked((uint)amount);
    SendInput(1, input, Marshal.SizeOf(typeof(INPUT)));
  }
  static void Send(ushort vk, ushort scan, uint flags) {
    var input = new INPUT[1];
    input[0].type = 1;
    input[0].u.ki.vk = vk;
    input[0].u.ki.scan = scan;
    input[0].u.ki.flags = flags;
    SendInput(1, input, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Key(ushort vk, bool up) {
    uint flags = up ? 2u : 0u;
    if ((vk >= 33 && vk <= 46) || (vk >= 91 && vk <= 92) || (vk >= 173 && vk <= 179)) flags |= 1u;
    Send(vk, (ushort)MapVirtualKey(vk, 0), flags);
  }
  public static void Text(string text) {
    foreach (char c in text) {
      if (c == '\r') continue;
      if (c == '\n') { Key(13, false); Key(13, true); continue; }
      Send(0, c, 4u);
      Send(0, c, 6u);
    }
  }
}
"@

[Keys]::Prepare()

function Send-Combo([string]$list, [int]$milliseconds) {
  $codes = @($list.Split(',') | ForEach-Object { [uint16]$_ })
  foreach ($code in $codes) { [Keys]::Key($code, $false) }
  Start-Sleep -Milliseconds $milliseconds
  [array]::Reverse($codes)
  foreach ($code in $codes) { [Keys]::Key($code, $true) }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $kind, $value = $line.Split(' ', 2)
  if ($kind -eq 'combo') {
    Send-Combo $value 30
  } elseif ($kind -eq 'hold') {
    $time, $list = $value.Split(' ', 2)
    Send-Combo $list ([int]$time)
  } elseif ($kind -eq 'move') {
    $x, $y = $value.Split(' ')
    [Keys]::Move([int]$x, [int]$y)
  } elseif ($kind -eq 'click') {
    $down, $up, $times = $value.Split(' ')
    for ($i = 0; $i -lt [int]$times; $i++) {
      [Keys]::Mouse([uint32]$down, 0)
      Start-Sleep -Milliseconds 20
      [Keys]::Mouse([uint32]$up, 0)
      Start-Sleep -Milliseconds 40
    }
  } elseif ($kind -eq 'scroll') {
    [Keys]::Mouse(2048, [int]$value)
  } elseif ($kind -eq 'text') {
    [Keys]::Text([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($value)))
  }
}
