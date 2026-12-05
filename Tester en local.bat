@echo off
rem Lance un petit serveur local pour tester l appli : http://localhost:8765 (fermer cette fenetre pour l arreter)
cd /d "%~dp0"
start "" cmd /c "timeout /t 2 >/dev/null & start http://localhost:8765/"
where py >/dev/null 2>/dev/null && (py -m http.server 8765 --bind 127.0.0.1 & goto :eof)
where python >/dev/null 2>/dev/null && (python -m http.server 8765 --bind 127.0.0.1 & goto :eof)
echo Python est introuvable. Installez Python 3 depuis https://www.python.org (cochez "Add python.exe to PATH").
pause
