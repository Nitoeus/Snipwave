"""Windows Gezgini sağ tık menüsü ("Snipwave ile Düzenle") ve .snipwave dosya ilişkisi (HKCU)."""
import ctypes
import os
import sys

from backend.config import APP_DIR, MEDIA_EXT, PROJECT_EXT


def resolve_launch_target():
    """Başlatma hedefi olarak (target_path, command_str, icon_str) döner."""
    if getattr(sys, "frozen", False):
        exe = os.path.abspath(sys.executable)
        return exe, f'"{exe}" "%1"', f'"{exe}",0'
    for candidate in (
        os.path.join(APP_DIR, "dist", "Snipwave.exe"),
        os.path.join(APP_DIR, "Snipwave.exe"),
    ):
        if os.path.isfile(candidate):
            return candidate, f'"{candidate}" "%1"', f'"{candidate}",0'
    pyw = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    py = pyw if os.path.isfile(pyw) else sys.executable
    script = os.path.join(APP_DIR, "snipwave.py")
    ico = os.path.join(APP_DIR, "assets", "snipwave.ico")
    icon_val = ico if os.path.isfile(ico) else f'"{py}",0'
    return script, f'"{py}" "{script}" "%1"', icon_val


def _read_default(winreg, root, subkey):
    try:
        with winreg.OpenKey(root, subkey, 0, winreg.KEY_READ) as k:
            val, _ = winreg.QueryValueEx(k, None)
            return val
    except OSError:
        return None


def _set_key(winreg, root, subkey, default_val=None, extra=None):
    with winreg.CreateKeyEx(root, subkey, 0, winreg.KEY_SET_VALUE) as k:
        if default_val is not None:
            winreg.SetValueEx(k, None, 0, winreg.REG_SZ, default_val)
        for name, val in (extra or {}).items():
            winreg.SetValueEx(k, name, 0, winreg.REG_SZ, val)


def _delete_tree(winreg, root, subkey):
    try:
        with winreg.OpenKey(root, subkey, 0, winreg.KEY_READ | winreg.KEY_WRITE) as k:
            subkeys = []
            i = 0
            while True:
                try:
                    subkeys.append(winreg.EnumKey(k, i))
                    i += 1
                except OSError:
                    break
        for child in subkeys:
            _delete_tree(winreg, root, subkey + "\\" + child)
        winreg.DeleteKey(root, subkey)
    except OSError:
        pass


def _notify_shell():
    if os.name == "nt":
        try:
            ctypes.windll.shell32.SHChangeNotify(0x08000000, 0x0000, None, None)
        except Exception:
            pass


def shell_integration_status(base_key="Software\\Classes"):
    target, _, _ = resolve_launch_target()
    if os.name != "nt":
        return {"supported": False, "installed": False, "contextMenu": False,
                "projectAssoc": False, "command": None, "target": target}
    import winreg
    cmd = _read_default(winreg, winreg.HKEY_CURRENT_USER,
                        f"{base_key}\\SystemFileAssociations\\.mp4\\shell\\SnipwaveEdit\\command")
    proj_ext = _read_default(winreg, winreg.HKEY_CURRENT_USER, f"{base_key}\\{PROJECT_EXT}")
    proj_cmd = _read_default(winreg, winreg.HKEY_CURRENT_USER,
                             f"{base_key}\\Snipwave.Project\\shell\\open\\command")
    ctx_ok = bool(cmd)
    proj_ok = (proj_ext == "Snipwave.Project") and bool(proj_cmd)
    return {
        "supported": True,
        "installed": ctx_ok and proj_ok,
        "contextMenu": ctx_ok,
        "projectAssoc": proj_ok,
        "command": cmd,
        "target": target,
    }


def install_shell_integration(lang="tr", base_key="Software\\Classes", notify=True):
    if os.name != "nt":
        raise RuntimeError("Windows dışı sistemlerde desteklenmiyor.")
    import winreg
    _, cmd_val, icon_val = resolve_launch_target()
    is_en = (lang == "en")
    edit_label = "Edit with Snipwave" if is_en else "Snipwave ile Düzenle"
    dir_label = "Open Folder in Snipwave" if is_en else "Snipwave'de Klasör Aç"
    proj_desc = "Snipwave Project" if is_en else "Snipwave Projesi"
    open_label = "Open with Snipwave" if is_en else "Snipwave ile Aç"

    hkcu = winreg.HKEY_CURRENT_USER
    for ext in sorted(MEDIA_EXT):
        sk = f"{base_key}\\SystemFileAssociations\\{ext}\\shell\\SnipwaveEdit"
        _set_key(winreg, hkcu, sk, edit_label, {"Icon": icon_val})
        _set_key(winreg, hkcu, sk + "\\command", cmd_val)

    dir_sk = f"{base_key}\\Directory\\shell\\SnipwaveOpen"
    _set_key(winreg, hkcu, dir_sk, dir_label, {"Icon": icon_val})
    _set_key(winreg, hkcu, dir_sk + "\\command", cmd_val)

    _set_key(winreg, hkcu, f"{base_key}\\{PROJECT_EXT}", "Snipwave.Project")
    _set_key(winreg, hkcu, f"{base_key}\\Snipwave.Project", proj_desc)
    _set_key(winreg, hkcu, f"{base_key}\\Snipwave.Project\\DefaultIcon", icon_val)
    _set_key(winreg, hkcu, f"{base_key}\\Snipwave.Project\\shell\\open", open_label)
    _set_key(winreg, hkcu, f"{base_key}\\Snipwave.Project\\shell\\open\\command", cmd_val)

    if notify:
        _notify_shell()
    return shell_integration_status(base_key)


def uninstall_shell_integration(base_key="Software\\Classes", notify=True):
    if os.name != "nt":
        return shell_integration_status(base_key)
    import winreg
    hkcu = winreg.HKEY_CURRENT_USER
    for ext in sorted(MEDIA_EXT):
        _delete_tree(winreg, hkcu, f"{base_key}\\SystemFileAssociations\\{ext}\\shell\\SnipwaveEdit")
    _delete_tree(winreg, hkcu, f"{base_key}\\Directory\\shell\\SnipwaveOpen")
    _delete_tree(winreg, hkcu, f"{base_key}\\Snipwave.Project")
    if _read_default(winreg, hkcu, f"{base_key}\\{PROJECT_EXT}") == "Snipwave.Project":
        _delete_tree(winreg, hkcu, f"{base_key}\\{PROJECT_EXT}")
    if notify:
        _notify_shell()
    return shell_integration_status(base_key)
