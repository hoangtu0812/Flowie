; The installer registers flowie:// so links work before Flowie is first opened. `--` stops a crafted
; link from being read as a command-line option.
; VI: Bộ cài đăng ký flowie:// để link dùng được cả khi chưa mở Flowie lần nào. `--` ngăn một link cố ý
; VI: bị hiểu thành tuỳ chọn dòng lệnh.
!macro customInstall
   WriteRegStr HKCU "Software\Classes\flowie" "" "URL:Flowie"
   WriteRegStr HKCU "Software\Classes\flowie" "URL Protocol" ""
   WriteRegStr HKCU "Software\Classes\flowie\DefaultIcon" "" "$appExe,0"
   WriteRegStr HKCU "Software\Classes\flowie\shell\open\command" "" '"$appExe" -- "%1"'
!macroend

; An update also runs the old uninstaller, and must keep the person's choice to start at login. The
; folder holds downloaded installers.
; VI: Khi cập nhật, bộ gỡ cũ cũng chạy, và phải giữ lựa chọn tự khởi động của người dùng. Thư mục này
; VI: chứa các bộ cài đã tải.
!macro customUnInstall
   ${ifNot} ${isUpdated}
      DeleteRegKey HKCU "Software\Classes\flowie"
      RMDir /r "$LOCALAPPDATA\@flowiedesktop-updater"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
   ${endIf}
!macroend
