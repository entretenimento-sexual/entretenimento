"""Diagnostic-only host observations for the preserved WPE integrated candidate."""
import json
import pathlib
import re
import subprocess
import sys
import time

out, stop = map(pathlib.Path, sys.argv[1:])
assert out.is_dir() and not stop.exists()
start = time.time()
# Fixed categories, no command arguments, environment, URLs or raw core dumps.
names = {"MiniBrowser", "WPENetworkProce", "WPEWebProcess", "WPEGPUProcess",
         "WebKitNetworkPr", "WebKitWebProces", "java", "node"}
kernel_pattern = re.compile(
    r"(oom.kill|out of memory|killed process|segfault|general protection fault|"
    r"trap invalid opcode|WPENetworkProce|WPEWebProcess|MiniBrowser)", re.I)
cgroup_root = pathlib.Path("/sys/fs/cgroup")
def read_text(path):
    try:
        return path.read_text().strip()
    except OSError:
        return None

def sample():
    fields = {}
    for line in (read_text(pathlib.Path("/proc/meminfo")) or "").splitlines():
        key, _, value = line.partition(":")
        if key in {"MemAvailable", "MemTotal", "SwapFree", "SwapTotal"}:
            fields[key] = int(value.split()[0])
    result = subprocess.run(["ps", "-eo", "pid=,ppid=,comm=,rss="],
                            capture_output=True, text=True, timeout=5, check=True)
    processes = []
    for line in result.stdout.splitlines():
        parts = line.split()
        if len(parts) == 4 and parts[2] in names:
            pid, ppid, name, rss = parts
            processes.append(dict(pid=int(pid), ppid=int(ppid), name=name, rssKiB=int(rss)))
    # Observe the runner cgroup and its ancestors, including the root.
    cg = read_text(pathlib.Path("/proc/self/cgroup")) or ""
    entry = next((x.split(":", 2)[2] for x in cg.splitlines()
                  if x.startswith("0::")), None)
    stats = []
    if entry is not None:
        current = cgroup_root / entry.lstrip("/")
        while current == cgroup_root or cgroup_root in current.parents:
            row = {"depth": len(stats)}
            for key in ("memory.current", "memory.max", "memory.events", "memory.events.local"):
                value = read_text(current / key)
                if value is not None:
                    row[key] = value
            stats.append(row)
            if current == cgroup_root:
                break
            current = current.parent
    return {"elapsedMs": round((time.time()-start)*1000),
            "memoryKiB": fields, "processes": processes, "cgroups": stats}

samples = 0
with (out / "native-process-samples.jsonl").open("w") as stream:
    # A hard bound prevents runaway logs if the enclosing runner is interrupted.
    while not stop.exists() and time.time()-start < 2700:
        stream.write(json.dumps(sample(), separators=(",", ":"))+"\n")
        stream.flush()
        samples += 1
        time.sleep(1)
    stream.write(json.dumps(sample(), separators=(",", ":"))+"\n")
    samples += 1

kernel_status = "unavailable"
matches = []
try:
    result = subprocess.run(["sudo", "-n", "journalctl", "-k", "--since",
                             "@"+str(int(start)), "--no-pager", "-o", "short-unix"],
                            capture_output=True, text=True, timeout=20)
    if result.returncode == 0:
        kernel_status = "read"
        # Only bounded kernel fault categories, not arbitrary journal contents.
        matches = [line[:500] for line in result.stdout.splitlines()
                   if kernel_pattern.search(line)][:200]
except (OSError, subprocess.TimeoutExpired):
    pass
(out / "native-kernel-faults.json").write_text(json.dumps(
    {"status": kernel_status, "matches": matches, "samples": samples},
    indent=2)+"\n")
print("native_process_observation_samples="+str(samples))
