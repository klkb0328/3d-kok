; 켜져 있는 3D 콕을 억지로 끄지 않는다. 하던 것을 저장하고 닫게 말해 준다
!macro customCheckAppRunning
  kokCheck:
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${if} $R0 == 0
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "3D 콕이 켜져 있어요.$\r$\n하던 것을 저장하고 창을 닫은 뒤 '다시 시도'를 눌러 주세요." /SD IDCANCEL IDRETRY kokCheck
    ${nsProcess::Unload}
    Quit
  ${endIf}
  ${nsProcess::Unload}
!macroend

; 사용자 이름에 빈칸이 있어도 .kok을 두 번 누르면 열리게 프로그램 자리를 따옴표로 묶는다
!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\KokWork.File\shell\open" "" "3D 콕으로 열기"
  WriteRegStr SHELL_CONTEXT "Software\Classes\KokWork.File\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
