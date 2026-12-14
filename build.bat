@echo off
rem Snipwave.exe'yi kaynak koddan yeniden derler (kod değiştikten sonra çalıştır).
setlocal
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
cd /d "%ROOT%"

python -m pip install --user --quiet pywebview pyinstaller imageio-ffmpeg || goto :err
for /f "delims=" %%F in ('python -c "import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())"') do set "FF=%%F"
if not exist "%TEMP%\snipwave_build\ffmpeg" mkdir "%TEMP%\snipwave_build\ffmpeg"
copy /y "%FF%" "%TEMP%\snipwave_build\ffmpeg\ffmpeg.exe" >nul

python -m PyInstaller --noconfirm --onefile --windowed --name Snipwave --icon "%ROOT%\assets\snipwave.ico" --version-file "%ROOT%\version_info.txt" ^
  --add-data "%ROOT%\index.html;." --add-data "%ROOT%\static;static" --add-data "%ROOT%\assets;assets" ^
  --add-binary "%TEMP%\snipwave_build\ffmpeg\ffmpeg.exe;ffmpeg" ^
  --hidden-import backend --hidden-import backend.config --hidden-import backend.media ^
  --hidden-import backend.ffmpeg_ops --hidden-import backend.win_shell --hidden-import backend.win_audio --hidden-import backend.updater --hidden-import backend.server ^
  --exclude-module imageio_ffmpeg --exclude-module tkinter ^
  --workpath "%TEMP%\snipwave_build\work" --specpath "%TEMP%\snipwave_build" --distpath "%ROOT%\dist" "%ROOT%\snipwave.py" || goto :err

echo.
echo dist\Snipwave.exe hazir.
pause
exit /b 0
:err
echo Derleme basarisiz.
pause
exit /b 1
