# -*- mode: python -*-
# PyInstaller: monta o Fio.exe (pasta build\windows\dist\Fio). Rodado pelo montar.ps1, no Windows.
import os

from PyInstaller.utils.hooks import collect_data_files

raiz = os.path.abspath(os.path.join(SPECPATH, "..", ".."))

a = Analysis(
    [os.path.join(SPECPATH, "entrada.py")],
    pathex=[raiz],
    datas=[(os.path.join(raiz, "ui"), "ui"),
           (os.path.join(raiz, "fio", "pagejs"), os.path.join("fio", "pagejs"))]
          + collect_data_files("tzdata"),
    hiddenimports=["fio.agenda_thunderbird", "dateutil.rrule", "dateutil.tz", "tzdata"],
    excludes=["gi", "tkinter", "unittest", "pydoc"],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="Fio", console=False,
          icon=os.path.join(SPECPATH, "fio.ico"), version=os.path.join(SPECPATH, "versao.txt"))
coll = COLLECT(exe, a.binaries, a.datas, name="Fio")
