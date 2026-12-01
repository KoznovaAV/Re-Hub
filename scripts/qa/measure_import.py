"""Measure XLSX import and list retrieval on an empty synthetic test database."""

import json
from time import perf_counter

from run_qa import Api, expect, import_clients, import_snapshot, prepare


def main():
    admin = Api()
    _, clients = admin.call("GET", "/api/v1/clients?limit=1")
    expect(clients["meta"]["total"] == 0, "Use a fresh disposable database")
    temp, pack = prepare("QDA", 4000)
    with temp:
        manifest = json.loads((pack / "manifest.json").read_text())
        start = perf_counter()
        _, directory = import_clients(admin, pack)
        counters = {"directory": directory["data"]["counters"]}
        expect(counters["directory"]["created"] == 4000, str(counters))
        expect(counters["directory"]["rows_errors"] == 0, str(counters))
        for name in ("snapshot_1", "snapshot_2"):
            _, snapshot = import_snapshot(admin, pack, name)
            counters[name] = snapshot["data"]["counters"]
            input_rows = sum(manifest["snapshot_row_counts"][name].values())
            expect(counters[name]["rows_ok"] == input_rows, str(counters))
            expect(counters[name]["rows_errors"] == 0, str(counters))

        period = "2026Q3"
        ids = set()
        offset = 0
        while True:
            _, page = admin.call("GET", f"/api/v1/call-list?period={period}&limit=1000&offset={offset}")
            ids.update(client["external_id"] for client in page["data"])
            offset += len(page["data"])
            if offset >= page["meta"]["total"]:
                break
            expect(page["data"], "List stopped before the reported total")
        elapsed = perf_counter() - start
        expect(len(ids) == offset and ids and all(code.startswith("QDA") for code in ids), "Unexpected candidate list")
        print(json.dumps({
            "seconds": round(elapsed, 3), "target_seconds": 1800,
            "period": period, "candidate_count": len(ids), "imports": counters,
            "seed": manifest["seed"], "generator": manifest["generator"],
        }, ensure_ascii=False, indent=2))
        expect(elapsed <= 1800, "Import and list exceeded the time limit")


if __name__ == "__main__":
    main()
