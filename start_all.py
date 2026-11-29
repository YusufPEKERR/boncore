import subprocess
import sys
import os
import time
import shutil

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def ensure_environment_path():
    """Windows'ta Python/Nodejs/Git/Go yollarını PATH'e dinamik olarak ekler."""
    if os.name == "nt":
        extra_paths = [
            r"C:\Program Files\Go\bin",
            r"C:\Program Files\nodejs",
            r"C:\Program Files\Python312",
            r"C:\Program Files\Python312\Scripts",
            r"C:\Program Files\Git\cmd",
            os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Python", "Python312"),
            os.path.join(os.environ.get("APPDATA", ""), "npm"),
        ]
        current_path = os.environ.get("PATH", "")
        for p in extra_paths:
            if os.path.isdir(p) and p.lower() not in current_path.lower():
                current_path = p + os.pathsep + current_path
        os.environ["PATH"] = current_path


def find_node():
    """node çalıştırılabilir dosyasını bulur."""
    ensure_environment_path()
    node_path = shutil.which("node.exe") or shutil.which("node")
    if not node_path:
        candidates = [
            r"C:\Program Files\nodejs\node.exe",
            os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "nodejs", "node.exe"),
        ]
        for c in candidates:
            if os.path.isfile(c):
                return c
    return node_path or "node"


def find_npm():
    """npm çalıştırılabilir dosyasını bulur."""
    ensure_environment_path()
    npm_path = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm_path:
        candidates = [
            r"C:\Program Files\nodejs\npm.cmd",
            os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "nodejs", "npm.cmd"),
            os.path.join(os.environ.get("APPDATA", ""), "npm", "npm.cmd"),
        ]
        for c in candidates:
            if os.path.isfile(c):
                return c
    return npm_path or "npm"


def kill_proc_tree(proc):
    """Süreç ve tüm alt çocuk süreçlerini temiz bir şekilde sonlandırır."""
    if not proc:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            proc.terminate()
    except Exception:
        pass


def latest_mtime(paths, extensions=None):
    """Verilen dosya veya dizinlerdeki en güncel değişiklik zamanını döndürür."""
    newest = 0.0
    for p in paths:
        if os.path.isfile(p):
            newest = max(newest, os.path.getmtime(p))
        elif os.path.isdir(p):
            for root, dirs, files in os.walk(p):
                dirs[:] = [d for d in dirs if d not in ("node_modules", "dist", ".git", ".vite")]
                for fname in files:
                    if extensions and not fname.endswith(extensions):
                        continue
                    fpath = os.path.join(root, fname)
                    try:
                        newest = max(newest, os.path.getmtime(fpath))
                    except OSError:
                        pass
    return newest


def read_secret_file(path):
    try:
        if os.path.isfile(path):
            with open(path, "r", encoding="utf-8") as f:
                return f.read().strip()
    except OSError:
        pass
    return ""


def main():
    print("=" * 60)
    print("  🚀 BONCORE RESTORAN POS & YÖNETİM SİSTEMİ BAŞLATICI")
    print("=" * 60)

    ensure_environment_path()
    force_rebuild = "--rebuild" in sys.argv
    dev_dual_mode = "--dev" in sys.argv
    base_dir = os.path.dirname(os.path.abspath(__file__))
    backend_go_dir = os.path.join(base_dir, "backend-go")
    backend_dir = os.path.join(base_dir, "backend")
    frontend_dir = os.path.join(base_dir, "frontend")

    backend_proc = None
    frontend_proc = None
    t_start = time.perf_counter()

    try:
        # 1. Build Go Fiber binary only when sources changed
        print("[1/2] Go Fiber Backend kontrol ediliyor...")
        go_exe = os.path.join(backend_go_dir, "boncore-pos-server.exe")
        go_latest = latest_mtime(
            [os.path.join(backend_go_dir, "cmd"), os.path.join(backend_go_dir, "internal"), os.path.join(backend_go_dir, "go.mod")],
            extensions=(".go", "go.mod"),
        )
        if force_rebuild or not os.path.isfile(go_exe) or go_latest > os.path.getmtime(go_exe):
            print("  -> boncore-pos-server.exe derleniyor...")
            subprocess.run(["go", "build", "-ldflags=-s -w", "-o", "boncore-pos-server.exe", "./cmd/server"], cwd=backend_go_dir, check=True)

        # 2. Build Frontend dist/ only when sources changed
        print("[2/2] React + Vite Frontend paketi kontrol ediliyor...")
        node_cmd = find_node()
        vite_bin = os.path.join(frontend_dir, "node_modules", "vite", "bin", "vite.js")
        use_direct_vite = os.path.isfile(vite_bin)
        dist_dir = os.path.join(frontend_dir, "dist")
        dist_index = os.path.join(dist_dir, "index.html")
        fe_latest = latest_mtime([
            os.path.join(frontend_dir, "src"),
            os.path.join(frontend_dir, "public"),
            os.path.join(frontend_dir, "index.html"),
            os.path.join(frontend_dir, "package.json"),
            os.path.join(frontend_dir, "vite.config.ts"),
            os.path.join(frontend_dir, "tsconfig.json"),
            os.path.join(frontend_dir, "tailwind.config.js"),
        ])
        if force_rebuild or not os.path.isfile(dist_index) or fe_latest > os.path.getmtime(dist_index):
            print("  -> Frontend kaynakları güncel değil, derleniyor (vite build)...")
            if use_direct_vite:
                subprocess.run([node_cmd, vite_bin, "build"], cwd=frontend_dir, check=True)
            else:
                npm_cmd = find_npm()
                subprocess.run([npm_cmd, "run", "build"], cwd=frontend_dir, shell=(os.name == "nt"), check=True)
        else:
            print("  -> Frontend derlemesi güncel, mevcut dist/ kullanılıyor (zorlamak için --rebuild).")

        env = os.environ.copy()
        if not env.get("BONCORE_SECRET_KEY"):
            sec = read_secret_file(os.path.join(backend_dir, ".auth_secret"))
            if sec:
                env["BONCORE_SECRET_KEY"] = sec
        if not env.get("BONCORE_MASTER_PASSWORD"):
            pwd = read_secret_file(os.path.join(backend_dir, ".master_password"))
            if pwd:
                env["BONCORE_MASTER_PASSWORD"] = pwd

        import urllib.request

        if dev_dual_mode:
            # Dual-process mode: Go on 8000 + Vite preview on 80
            env.setdefault("PORT", "8000")
            env["SERVE_FRONTEND"] = "false"
            backend_proc = subprocess.Popen([go_exe], cwd=backend_go_dir, env=env)
            if use_direct_vite:
                frontend_proc = subprocess.Popen([node_cmd, vite_bin, "preview", "--host"], cwd=frontend_dir)
            else:
                frontend_proc = subprocess.Popen([find_npm(), "run", "preview"], cwd=frontend_dir, shell=(os.name == "nt"))

            backend_ready = False
            frontend_ready = False
            deadline = time.perf_counter() + 20.0
            while (not backend_ready or not frontend_ready) and time.perf_counter() < deadline:
                if not backend_ready:
                    try:
                        with urllib.request.urlopen("http://127.0.0.1:8000/health", timeout=0.5) as resp:
                            if resp.status == 200:
                                backend_ready = True
                    except Exception:
                        pass
                if not frontend_ready:
                    try:
                        with urllib.request.urlopen("http://127.0.0.1:80/", timeout=0.5) as resp:
                            if resp.status == 200:
                                frontend_ready = True
                    except Exception:
                        pass
                if not backend_ready or not frontend_ready:
                    time.sleep(0.05)
        else:
            # Production single-binary mode: Go Fiber serves both Frontend dist/ & API/WS directly on Port 80
            if env.get("BONCORE_SECRET_KEY") and env.get("BONCORE_MASTER_PASSWORD"):
                env.setdefault("BONCORE_ENV", "production")
            env.setdefault("PORT", "80")
            env["SERVE_FRONTEND"] = "true"
            env["FRONTEND_DIST_DIR"] = dist_dir
            env.setdefault("CORS_ALLOW_ORIGINS", "https://boncoreapp.me,http://localhost,http://127.0.0.1")

            backend_proc = subprocess.Popen([go_exe], cwd=backend_go_dir, env=env)

            port = env.get("PORT", "80")
            deadline = time.perf_counter() + 15.0
            while time.perf_counter() < deadline:
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=0.5) as resp:
                        if resp.status == 200:
                            break
                except Exception:
                    time.sleep(0.05)

        elapsed = time.perf_counter() - t_start
        print("\n" + "=" * 60)
        print(f"  ✨ BONCORE SİSTEMİ AKTİF VE KULLANIMA HAZIR! ({elapsed:.2f} sn)")
        print("=" * 60)
        print("  🖥️  POS & Web Arayüzü : http://localhost (Port 80)")
        print("  ⚡ Sağlık Kontrolü     : http://localhost/health")
        print("  ⚡ WebSocket Hub       : ws://localhost/ws/all")
        print("  🔒 Çalışma Modu        :", env.get("BONCORE_ENV", "development"))
        print("------------------------------------------------------------")
        print("  🔑 Giriş Bilgileri:")
        print("     Personel ve Yönetici PIN kodlarınızı Yönetim Paneli > Kullanıcılar")
        print("     ekranından görüntüleyebilir veya güncelleyebilirsiniz.")
        print("=" * 60)
        print("  Durdurmak için Ctrl+C tuşlarına basınız.\n")

        backend_proc.wait()
        if frontend_proc:
            frontend_proc.wait()
    except KeyboardInterrupt:
        print("\nSistem kapatılıyor...")
    except Exception as e:
        print(f"\n[HATA] Bir sorun oluştu: {e}")
    finally:
        kill_proc_tree(backend_proc)
        kill_proc_tree(frontend_proc)


if __name__ == "__main__":
    main()
