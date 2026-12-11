import sys

if sys.platform == "win32":
    from .janela_win import main
else:
    from .app import main

if __name__ == "__main__":
    sys.exit(main())
