@echo off
:: Frees network ports that Windows sometimes reserves for itself
:: (the cause of "ports are not available ... forbidden by its access permissions").
:: Needs administrator rights: Windows will ask for permission.
net session >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath %~f0" & exit /b)
echo Restarting the Windows NAT service...
net stop winnat
net start winnat
echo.
echo Done. Now double-click start.cmd again.
pause
