!macro customInstall
  IfFileExists "$INSTDIR\resources\vbcable\VBCABLE_Setup_x64.exe" 0 skipCable
  MessageBox MB_YESNO|MB_ICONQUESTION "Set up the PocketDeck microphone?$\r$\n$\r$\nThis installs VB-CABLE by VB-Audio (www.vb-cable.com). VB-CABLE is donationware: if you find it useful, please support VB-Audio.$\r$\n$\r$\nChoose No if VB-CABLE is already installed." /SD IDNO IDNO skipCable
  ExecWait '"$INSTDIR\resources\vbcable\VBCABLE_Setup_x64.exe" -i -h'
  SetRebootFlag true
  MessageBox MB_OK|MB_ICONINFORMATION "Restart your PC to finish setting up the microphone." /SD IDOK
  skipCable:
!macroend
