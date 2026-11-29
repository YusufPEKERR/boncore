import subprocess
import sys
import os
import time
import signal
import shutil

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

def ensure_environment_path():
    """Windows'ta son kurulan Python/Nodejs/Git yollarını PATH'e dinamik olarak ekler."""
    if os.name == "nt":
        extra_paths = [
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
    """node çalıştırılabilir dosyasını bulur (npm.cmd kabuk gecikmesini atlamak için)."""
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
        # Doğrudan bilinen konumlara bak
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

def main():
    print("=" * 60)
    print("  🚀 BONCORE RESTORAN POS & YÖNETİM SİSTEMİ BAŞLATICI")
    print("=" * 60)

    ensure_environment_path()
    force_rebuild = "--rebuild" in sys.argv
    base_dir = os.path.dirname(os.path.abspath(__file__))
    backend_go_dir = os.path.join(base_dir, "backend-go")
    frontend_dir = os.path.join(base_dir, "frontend")

    backend_proc = None
    frontend_proc = None

    t_start = time.perf_counter()
    try:
        # 1. Start Go Fiber Backend (rebuild automatically when Go sources changed)
        print("[1/2] Go Fiber Backend başlatılıyor (Port 8000)...")
        go_exe = os.path.join(backend_go_dir, "boncore-pos-server.exe")
        go_latest = latest_mtime(
            [os.path.join(backend_go_dir, "cmd"), os.path.join(backend_go_dir, "internal"), os.path.join(backend_go_dir, "go.mod")],
            extensions=(".go", "go.mod"),
        )
        if force_rebuild or not os.path.isfile(go_exe) or go_latest > os.path.getmtime(go_exe):
            print("  -> boncore-pos-server.exe derleniyor...")
            subprocess.run(["go", "build", "-o", "boncore-pos-server.exe", "./cmd/server"], cwd=backend_go_dir, check=True)

        backend_proc = subprocess.Popen(
            [go_exe],
            cwd=backend_go_dir
        )

        # 2. Check Frontend build & launch Vite Preview directly via Node (skipping slow npm.cmd wrapper)
        print("[2/2] React + Vite Frontend başlatılıyor (Port 80)...")
        node_cmd = find_node()
        vite_bin = os.path.join(frontend_dir, "node_modules", "vite", "bin", "vite.js")
        use_direct_vite = os.path.isfile(vite_bin)

        dist_index = os.path.join(frontend_dir, "dist", "index.html")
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

        if use_direct_vite:
            frontend_proc = subprocess.Popen(
                [node_cmd, vite_bin, "preview", "--host"],
                cwd=frontend_dir,
            )
        else:
            npm_cmd = find_npm()
            frontend_proc = subprocess.Popen(
                [npm_cmd, "run", "preview"],
                cwd=frontend_dir,
                shell=(os.name == "nt")
            )

        import urllib.request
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

        elapsed = time.perf_counter() - t_start
        print("\n" + "=" * 60)
        print(f"  ✨ BONCORE SİSTEMİ AKTİF VE KULLANIMA HAZIR! ({elapsed:.2f} sn)")
        print("=" * 60)
        print("  🖥️  POS & Web Arayüzü : http://localhost (Port 80)")
        print("  ⚡ Go POS Server       : http://localhost:8000/health")
        print("  ⚡ WebSocket Hub       : ws://localhost:8000/ws/all")
        print("------------------------------------------------------------")
        print("  🔑 Giriş Bilgileri:")
        print("     Personel ve Yönetici PIN kodlarınızı Yönetim Paneli > Kullanıcılar")
        print("     ekranından görüntüleyebilir veya güncelleyebilirsiniz.")
        print("=" * 60)
        print("  Durdurmak için Ctrl+C tuşlarına basınız.\n")

        backend_proc.wait()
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
