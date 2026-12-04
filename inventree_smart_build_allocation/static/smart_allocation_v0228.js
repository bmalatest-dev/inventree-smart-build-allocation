const React = globalThis.React;

function SmartAllocationPanel(props) {
  const e = React.createElement;
  const cfg = props?.context || props || {};
  const buildId = Number(cfg.build_id);
  const groupUrl = cfg.group_url;
  const previewUrl = cfg.preview_url;
  const commitUrl = cfg.commit_url;

  const [data, setData] = React.useState(null);
  const [order, setOrder] = React.useState([]);
  const [preview, setPreview] = React.useState(null);
  const [previewRevision, setPreviewRevision] = React.useState(0);
  const [msg, setMsg] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [overrides, setOverrides] = React.useState({});
  const [staged, setStaged] = React.useState({});
  const stagedKeys = Object.keys(staged);
  const hasStaged = stagedKeys.length > 0;
  const [editing, setEditing] = React.useState(null);
  const [selected, setSelected] = React.useState({});
  const [approved, setApproved] = React.useState({});
  const [commitResult, setCommitResult] = React.useState(null);
  const [pendingConfirm, setPendingConfirm] = React.useState(false);
  const [splitDraft, setSplitDraft] = React.useState({});
  const [collapsed, setCollapsed] = React.useState({ easy: true });

  const csrf = () => document.cookie.match(/csrftoken=([^;]+)/)?.[1] || "";

  const load = React.useCallback(() => {
    if (!groupUrl) {
      setMsg("Smart Allocation configuration is missing the group endpoint.");
      return;
    }

    setBusy(true);
    fetch(groupUrl, { credentials: "same-origin" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Load failed");
        return d;
      })
      .then((d) => {
        setData(d);
        setOrder(d.build_ids || (Number.isFinite(buildId) ? [buildId] : []));
        setMsg("");
      })
      .catch((err) => setMsg(String(err)))
      .finally(() => setBusy(false));
  }, [groupUrl, buildId]);

  React.useEffect(() => {
    load();
  }, [load]);

  const add = (id) => setOrder((s) => (s.includes(id) ? s : [...s, id]));

  const remove = (id) => {
    if (id !== buildId) setOrder((s) => s.filter((x) => x !== id));
  };

  const move = (id, delta) =>
    setOrder((s) => {
      const a = [...s];
      const i = a.indexOf(id);
      const j = i + delta;
      if (i <= 0 || j <= 0 || j >= a.length) return s;
      [a[i], a[j]] = [a[j], a[i]];
      return a;
    });

  const saveCurrentGroup = () => {
    if (!groupUrl) return Promise.reject(new Error("Shared Allocation Group URL is unavailable."));
    return fetch(groupUrl, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": csrf(),
      },
      body: JSON.stringify({ build_ids: order }),
    }).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Save failed");
      setOrder(d.build_ids || order);
      return d;
    });
  };

  const save = () => {
    setBusy(true);
    setPreview(null);
    saveCurrentGroup()
      .then(() => setMsg("Shared Allocation Group and sequence saved."))
      .catch((err) => setMsg(String(err)))
      .finally(() => setBusy(false));
  };

  const analyze = () => {
    if (hasStaged) {
      refreshStaged(true);
      return;
    }
    setBusy(true);
    setMsg("");
    setPreview(null);
    setSelected({});
    setApproved({});
    setCommitResult(null);

    saveCurrentGroup()
      .then(() =>
        fetch(previewUrl, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", "X-CSRFToken": csrf() },
          body: JSON.stringify({ overrides }),
        })
      )
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Preview failed");
        return d;
      })
      .then((d) => {
        setPreview(d);
        setSelected({});
        setApproved({});
        setCommitResult(null);
      })
      .catch((err) => setMsg(String(err)))
      .finally(() => setBusy(false));
  };

  const byId = {};
  (data?.builds || []).forEach((b) => {
    byId[b.pk] = b;
  });

  const box = {
    padding: "10px",
    border: "1px solid #bbb",
    borderRadius: "5px",
    marginBottom: "10px",
  };

  const link = (href, label) =>
    href ? e("a", { href, style: { fontWeight: 600 } }, label) : e("strong", null, label);

  const buildDisplay = (r) =>
    e("div", null,
      link(r.build_url, r.build),
      r.build_part?.label ? " — " : "",
      r.build_part?.label ? link(r.build_part.url, r.build_part.label) : null
    );

  const stageOverride = (key, picks) => {
    setStaged((current) => ({ ...current, [key]: picks }));
    setEditing(null);
    setPendingConfirm(false);
  };

  const restoreStock = (r) => stageOverride(r.override_key, null);

  const refreshStaged = async (saveGroup = false) => {
    if (!hasStaged || busy) return;
    const nextOverrides = { ...overrides };
    for (const key of stagedKeys) {
      if (staged[key]) nextOverrides[key] = staged[key];
      else delete nextOverrides[key];
    }

    setBusy(true);
    setMsg("");
    setPendingConfirm(false);
    try {
      if (saveGroup) await saveCurrentGroup();
      const response = await fetch(previewUrl, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrf() },
        body: JSON.stringify({ overrides: nextOverrides }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Preview failed");

      const previousRows = selectedPreviewRows(Object.keys(selected));
      const nextRows = selectedPreviewRows(null, result);
      const nextSelected = {};
      const nextApproved = {};
      for (const [key, entry] of Object.entries(nextRows)) {
        if (Object.hasOwn(staged, key)) continue;
        if (JSON.stringify(entry) !== JSON.stringify(previousRows[key])) continue;
        if (selected[key]) nextSelected[key] = true;
        if (selected[key] && approved[key]) nextApproved[key] = true;
      }

      let unresolved = 0;
      for (const key of stagedKeys) {
        const picks = staged[key];
        if (!picks) continue;
        const row = nextRows[key]?.row;
        const planned = row?.stock_id
          ? [{ stock_id: row.stock_id, qty: row.allocate_qty }]
          : row?.stock_items || [];
        const matches = row?.manual_override && planned.length === picks.length &&
          picks.every((pick) => planned.some((item) =>
            Number(item.stock_id) === pick.stock_id &&
            Math.abs(Number(item.qty) - pick.quantity) <= 0.000001
          ));
        if (matches) nextSelected[key] = true;
        else unresolved += 1;
      }

      setOverrides(nextOverrides);
      setStaged({});
      setEditing(null);
      setPreviewRevision((revision) => revision + 1);
      setPreview(result);
      setSelected(nextSelected);
      setApproved(nextApproved);
      setCommitResult(null);
      setMsg(unresolved
        ? `${unresolved} manual selection(s) could not be applied. Review the affected lines before committing.`
        : "Manual changes applied. Review the updated plan and approve any selected warnings.");
    } catch (err) {
      setMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const openSplitEditor = (r) => {
    const key = r.override_key;
    const picks = Object.hasOwn(staged, key) ? staged[key] : overrides[key];
    const draft = Object.fromEntries((picks || []).map((pick) =>
      [pick.stock_id, String(pick.quantity)]
    ));
    setSplitDraft({ [key]: draft });
    setEditing(key);
    setPendingConfirm(false);
  };

  const stagedStatus = (r) => {
    if (!Object.hasOwn(staged, r.override_key)) return null;
    const picks = staged[r.override_key];
    return e("div", { key: "staged", style: { marginTop: "6px" } },
      picks ? `Staged: ${picks.map((pick) => `#${pick.stock_id} × ${pick.quantity}`).join(", ")}`
        : "Recommendation restore staged",
      " ",
      e("button", { disabled: busy, onClick: () => {
        setStaged((current) => {
          const next = { ...current };
          delete next[r.override_key];
          return next;
        });
      } }, "Undo")
    );
  };

  const splitEditor = (r) => {
    if (editing !== r.override_key) return null;
    const draft = splitDraft[r.override_key] || {};
    const total = Object.values(draft).reduce((a, b) => a + (Number(b) || 0), 0);
    const required = Number(r.allocate_qty || r.bom_qty || r.required || 0);
    const options = r.stock_options || [];
    const invalid = options.filter(x => {
      const raw = draft[x.stock_id];
      if (raw === undefined || raw === "") return false;
      const qty = Number(raw);
      return !Number.isFinite(qty) || qty < 0 || qty > Number(x.quantity) || (qty > 0 && !x.selectable);
    });
    const totalAvailable = options.filter(x=>x.selectable).reduce((s,x)=>s+Number(x.quantity||0),0);
    return e("div", { style: { border: "1px solid #aaa", padding: "10px", marginTop: "8px" } },
      e("strong", null, "Manually Allocate Stock — multiple packages"),
      e("p", null, `Selectable stock: ${totalAvailable}. ${totalAvailable < required ? `Shortage: ${required-totalAvailable}.` : ""}`),
      e("p", null, `Required: ${required}. Selected: ${total}. ${total > required ? `Overallocated: ${total-required}` : `Remaining: ${required-total}`}.${total > required ? " Reduce selected quantities before applying." : ""}`),
      ...options.map(x =>
        e("label", { key: x.stock_id, style: { display: "block", margin: "8px 0" } },
          `Stock #${x.stock_id}${x.batch_id ? ` • Batch: ${x.batch_id}` : ""} • ${x.location} • Available ${x.quantity}`,
          x.warnings?.length ? ` • ${x.warnings.join("; ")}` : "",
          Number(draft[x.stock_id]) > Number(x.quantity) ? e("strong", {style:{color:"#b42318"}}, ` • Exceeds available stock by ${Number(draft[x.stock_id])-Number(x.quantity)}`) : null,
          e("input", { type: "number", min: 0, max: x.quantity, step: 1,
            disabled: busy || !x.selectable, value: draft[x.stock_id] ?? "",
            placeholder: "Qty", style: { marginLeft: "8px", width: "75px" },
            onChange: ev => setSplitDraft(prev => ({
              ...prev, [r.override_key]: { ...(prev[r.override_key] || {}), [x.stock_id]: ev.target.value }
            }))
          })
        )
      ),
      invalid.length ? e("p", {role:"alert",style:{color:"#b42318"}}, "Correct invalid StockItem quantities before applying.") : null,
      e("button", { disabled: busy || invalid.length>0 || Math.abs(total-required)>0.000001 || !Object.entries(draft).some(([,q])=>Number(q)>0),
        onClick: () => {
          const picks = Object.entries(draft)
            .filter(([, quantity]) => Number(quantity) > 0)
            .map(([stockId, quantity]) => ({ stock_id: Number(stockId), quantity: Number(quantity) }));
          stageOverride(r.override_key, picks);
        }
      }, "Stage Manual Allocation"),
      e("button", { disabled: busy, style: {marginLeft:"8px"}, onClick:()=>setEditing(null) }, "Cancel")
    );
  };

  const setSectionSelected = (rows, value) => {
    const next = { ...selected };
    (rows || []).forEach((r) => {
      if (r.commit_key) next[r.commit_key] = value;
    });
    setSelected(next);
  };

  const setSectionApproved = (rows, value) => {
    const next = { ...approved };
    (rows || []).forEach((r) => {
      if (r.commit_key && selected[r.commit_key]) next[r.commit_key] = value;
    });
    setApproved(next);
  };

  const selectedKeys = () => Object.keys(selected).filter((k) => selected[k]);

  const requestCommit = () => {
    if (hasStaged || editing) return;
    if (!selectedKeys().length) {
      setMsg("Select at least one allocation to commit.");
      return;
    }
    const warnings = pendingWarnings();
    if (warnings.length) {
      setPendingConfirm(false);
      setCollapsed((current) => ({
        ...current,
        ...Object.fromEntries(warnings.map(({ section }) => [section, false])),
      }));
      return;
    }
    setMsg("");
    setPendingConfirm(true);
  };

  const selectedPreviewRows = (keys, plan = preview) => {
    const wanted = keys ? new Set(keys) : null;
    const rows = {};
    if (!plan) return rows;
    ["easy", "variant", "spillage", "location", "multi"].forEach((sectionName) => {
      (plan[sectionName] || []).forEach((row) => {
        if (row.commit_key && (!wanted || wanted.has(row.commit_key))) {
          rows[row.commit_key] = { section: sectionName, row };
        }
      });
    });
    return rows;
  };

  const pendingWarnings = () => Object.values(selectedPreviewRows(selectedKeys()))
    .filter(({ section, row }) => section !== "easy" && !approved[row.commit_key]);

  const warningLabels = {
    variant: "Variant stock",
    spillage: "Spillage warning",
    location: "Location warning",
    multi: "Multiple StockItems",
  };

  const commitKeys = (keys) => {
    if (hasStaged || editing) return;
    const warningRows = selectedPreviewRows(keys);
    if (Object.entries(warningRows).some(([key, value]) => value.section !== "easy" && !approved[key])) {
      setMsg("Approval is required before committing this warning allocation.");
      return;
    }
    if (!keys.length) return;
    setBusy(true);
    setMsg("");
    setCommitResult(null);
    fetch(commitUrl, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRFToken": csrf() },
      body: JSON.stringify({
        selected: keys,
        approved: Object.keys(approved).filter((k) => approved[k]),
        overrides,
        selected_rows: selectedPreviewRows(keys),
      }),
    })
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error || "Commit failed"); return d; })
      .then((d) => {
        setCommitResult(d);
        setMsg(d.message || "Allocation committed.");
        const nextOverrides = { ...overrides };
        keys.forEach((key) => delete nextOverrides[key]);
        setOverrides(nextOverrides);
        setPreview(null);
        setSelected({});
        setApproved({});
        return fetch(previewUrl, {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json", "X-CSRFToken": csrf() },
          body: JSON.stringify({ overrides: nextOverrides }),
        }).then(async (r) => { const pd = await r.json(); if (!r.ok) throw new Error(pd.error || "Committed, but preview refresh failed"); return pd; });
      })
      .then((pd) => {
        setPreview(pd);
        setSelected({});
        setApproved({});
      })
      .catch((err) => setMsg(String(err)))
      .finally(() => setBusy(false));
  };

  const performCommit = () => {
    const keys = selectedKeys();
    const warningRows = selectedPreviewRows(keys);
    if (Object.entries(warningRows).some(([key, value]) => value.section !== "easy" && !approved[key])) {
      setPendingConfirm(false);
      setMsg("Approval is required for every selected warning allocation.");
      return;
    }
    if (!keys.length) {
      setPendingConfirm(false);
      setMsg("Select at least one allocation to commit.");
      return;
    }
    setPendingConfirm(false);
    commitKeys(keys);
  };

  const partBits = (value) => {
    const text = String(value || "");
    const idx = text.indexOf(" - ");
    return idx >= 0 ? { mpn: text.slice(0, idx), description: text.slice(idx + 3) } : { mpn: text, description: "" };
  };

  const cellStyle = {
    padding: "7px 9px", border: "1px solid #d7d7d7", verticalAlign: "top",
    textAlign: "left", lineHeight: 1.3
  };
  const headStyle = {
    padding: "7px 9px", border: "1px solid #c7c7c7", verticalAlign: "bottom",
    textAlign: "left", whiteSpace: "nowrap", fontWeight: 700,
    background: "rgba(127,127,127,0.10)"
  };
  const tableWrap = { overflowX: "auto", width: "100%", marginTop: "8px" };
  const tableStyle = { width: "100%", minWidth: "1050px", borderCollapse: "collapse", fontSize: "0.92em" };
  const compactId = { whiteSpace: "nowrap" };

  const componentCell = (r) => {
    const p = partBits(r.part);
    return e("div", null,
      link(r.part_url, p.mpn || r.part),
      p.description ? e("div", { style: { opacity: 0.78, marginTop: "3px", maxWidth: "320px" } }, p.description) : null
    );
  };

  const allocationTable = (rows, kind, sectionKey) =>
    e("div", { style: tableWrap },
      e("table", { style: tableStyle },
        e("thead", null,
          e("tr", null,
            ["", "Build Order", "Component", "Required Qty", "Packaging", "Stock / Batch", "Storage Location", "Allocate Qty", "Spillage", "Projected Qty", "Actions"].map((h, i) =>
              e("th", { key: `h-${i}`, style: headStyle }, h)
            )
          )
        ),
        e("tbody", null,
          ...rows.map((r, i) => {
            const actions = [];
            if (r.stock_options) {
              actions.push(e("button", { key: "split", disabled: busy, onClick: () => openSplitEditor(r) }, "Manual Allocation"));
              if (overrides[r.override_key]) actions.push(e("button", { key: "restore", disabled: busy, onClick: () => restoreStock(r), style: { marginLeft: "6px" } }, "Restore Recommendation"));
            }
            if (r.commit_key) {
              actions.push(e("button", {
                key: "commit-line", disabled: busy || hasStaged || !!editing || (kind === "warning" && !approved[r.commit_key]),
                style: { marginLeft: "6px", fontWeight: 600 },
                onClick: () => commitKeys([r.commit_key])
              }, kind === "warning" ? "Approve & Allocate Line" : "Allocate Line"));
            }
            const rowShade = i % 2 ? "rgba(127,127,127,0.035)" : "transparent";
            return e(React.Fragment, { key: `${kind}-${r.commit_key || i}` },
              e("tr", { style: { background: rowShade } },
                e("td", { style: { ...cellStyle, width: "32px", textAlign: "center" } }, r.commit_key && ["easy", "warning"].includes(kind)
                  ? e("input", { type: "checkbox", checked: !!selected[r.commit_key], onChange: ev => setSelected({ ...selected, [r.commit_key]: ev.target.checked }), disabled: busy, title: "Allocate this item" }) : null),
                e("td", { style: { ...cellStyle, minWidth: "175px" } }, buildDisplay(r)),
                e("td", { style: { ...cellStyle, minWidth: "245px" } }, componentCell(r)),
                e("td", { style: { ...cellStyle, whiteSpace: "nowrap", textAlign: "right" } }, r.required ?? r.bom_qty ?? r.allocate_qty ?? "—"),
                e("td", { style: { ...cellStyle, whiteSpace: "nowrap" } }, r.packaging || "—"),
                e("td", { style: { ...cellStyle, minWidth: "180px" } }, r.stock_id ? e("div", null,
                  e("div", { style: compactId }, `Stock #${r.stock_id}`),
                  e("div", { style: { opacity: 0.8, marginTop: "2px", overflowWrap: "anywhere" } }, r.batch_id || "No batch")) : "—"),
                e("td", { style: { ...cellStyle, minWidth: "145px" } }, r.location || "—"),
                e("td", { style: { ...cellStyle, whiteSpace: "nowrap", textAlign: "right" } }, r.allocate_qty ?? "—"),
                e("td", { style: { ...cellStyle, whiteSpace: "nowrap", textAlign: "right" } }, r.spillage ?? 0),
                e("td", { style: { ...cellStyle, whiteSpace: "nowrap", textAlign: "right" } }, r.projected_before != null ? `${r.projected_before} → ${r.projected_after}` : "—"),
                e("td", { style: { ...cellStyle, minWidth: "170px" } }, ...actions, stagedStatus(r),
                  kind === "warning" && r.commit_key ? e("label", { style: { display: "block", marginTop: "6px", whiteSpace: "nowrap" } },
                    e("input", { type: "checkbox", checked: !!approved[r.commit_key], onChange: ev => setApproved({ ...approved, [r.commit_key]: ev.target.checked }), disabled: busy || !selected[r.commit_key] }),
                    sectionKey === "variant" ? " Approve variant" : " Approve exception") : null)
              ),
              r.stock_items ? e("tr", null, e("td", { colSpan: 11, style: cellStyle },
                e("strong", null, "Allocation plan: "), r.stock_items.map((x) => `Stock #${x.stock_id}${x.batch_id ? ` [${x.batch_id}]` : ""} • ${x.location || "Unknown"} • Allocate ${x.qty} • Available before ${x.projected_before ?? "—"} • Remaining after ${x.projected_after ?? "—"} • Spillage reserve ${x.spillage_reserved ?? 0}`).join(" | "))) : null,
              r.message ? e("tr", null, e("td", { colSpan: 11, style: { ...cellStyle, background: "rgba(127,127,127,0.035)" } }, r.message)) : null,
              editing === r.override_key
                ? e("tr", { key: "editor", "data-manual-editor": "1" }, e("td", { colSpan: 12, style: cellStyle }, splitEditor(r)))
                : null
            );
          })
        )
      )
    );

  const decisionTable = (rows) =>
    e("div", { style: tableWrap },
      ...rows.map((r, groupIndex) => {
        const opts = r.options || [];
        return e("div", { key: `decision-group-${r.override_key || r.part || groupIndex}`, style: { marginBottom: "14px" } },
          e("div", { style: { border: "1px solid #c7c7c7", borderBottom: "none", padding: "8px 10px", background: "rgba(127,127,127,0.08)" } },
            e("div", { style: { display: "flex", gap: "18px", flexWrap: "wrap", alignItems: "baseline" } },
              e("div", null, e("strong", null, "Build: "), buildDisplay(r)),
              e("div", null, e("strong", null, "Component: "), componentCell(r)),
              e("div", null, e("strong", null, "Required Qty: "), r.required ?? "—"),
              e("div", null, e("strong", null, "Packaging: "), r.packaging || "—"),
              r.stock_options?.length ? e("button", { disabled: busy, onClick: () => openSplitEditor(r) }, "Manually Allocate") : null,
              overrides[r.override_key] ? e("button", { disabled: busy, onClick: () => restoreStock(r) }, "Restore Recommendation") : null,
              stagedStatus(r)
            ),
            r.message ? e("div", { style: { marginTop: "5px" } }, e("strong", null, "Status: "), r.message) : null
          ),
          e("table", { style: { ...tableStyle, minWidth: "980px", marginTop: 0 } },
            e("thead", null, e("tr", null,
              ["Stock", "Batch", "Packaging", "Storage Location", "Physical Qty", "Allocated Elsewhere", "Unallocated Qty", "Auto Available", "Reason / Action Needed"].map((h, i) =>
                e("th", { key: `mh-${i}`, style: headStyle }, h)))),
            e("tbody", null,
              ...(opts.length ? opts : [null]).map((x, i) => e("tr", { key: `decision-${x?.stock_id || i}`, style: { background: i % 2 ? "rgba(127,127,127,0.035)" : "transparent" } },
                e("td", { style: { ...cellStyle, whiteSpace: "nowrap" } }, x?.stock_id ? `#${x.stock_id}` : "—"),
                e("td", { style: { ...cellStyle, minWidth: "210px", overflowWrap: "anywhere" } }, x?.batch_id || "—"),
                e("td", { style: { ...cellStyle, whiteSpace: "nowrap" } }, x?.packaging || "—"),
                e("td", { style: { ...cellStyle, minWidth: "160px" } }, x?.location || "—"),
                e("td", { style: { ...cellStyle, textAlign: "right", whiteSpace: "nowrap" } }, x?.physical_quantity ?? "—"),
                e("td", { style: { ...cellStyle, textAlign: "right", whiteSpace: "nowrap" } }, x?.outside_allocated ?? "—"),
                e("td", { style: { ...cellStyle, textAlign: "right", whiteSpace: "nowrap" } }, x?.unallocated_quantity ?? "—"),
                e("td", { style: { ...cellStyle, textAlign: "right", whiteSpace: "nowrap" } }, x?.quantity ?? "—"),
                e("td", { style: { ...cellStyle, minWidth: "300px" } }, x?.reason || (!opts.length ? r.message : "") || "—")
              ))
            )
          ),
          splitEditor(r)
        );
      })
    );

  const section = (title, rows, kind, sectionKey = kind) => {
    if (!rows?.length) return null;
    const isCollapsed = !!collapsed[sectionKey];
    const toggle = () => setCollapsed((prev) => ({ ...prev, [sectionKey]: !isCollapsed }));
    const isDecision = ["manual", "insufficient"].includes(kind);

    return e("div", { style: box },
      e("button", { type: "button", onClick: toggle, style: { border: "none", background: "transparent", padding: 0, cursor: "pointer", fontWeight: 700 } }, `${isCollapsed ? "▶" : "▼"} ${title} (${rows.length})`),
      !isCollapsed && ["easy", "warning"].includes(kind)
        ? e("div", { style: { margin: "7px 0" } },
            e("button", { onClick: () => setSectionSelected(rows, true), disabled: busy }, "Select All"),
            e("button", { onClick: () => setSectionSelected(rows, false), disabled: busy, style: { marginLeft: "6px" } }, "Deselect All"),
            kind === "warning" ? e("button", { onClick: () => setSectionApproved(rows, true), disabled: busy, style: { marginLeft: "6px" } }, sectionKey === "variant" ? "Approve Selected Variants" : "Approve Selected Warnings") : null)
        : null,
      !isCollapsed ? (isDecision ? decisionTable(rows) : allocationTable(rows, kind, sectionKey)) : null,
      !isCollapsed && kind === "manual" ? e("div", { style: { marginTop: "8px", fontWeight: 600 } }, "Manual review required: automatic allocation cannot satisfy the requirement, but stock exists which requires a user decision.") : null
    );
  };

  const warningReview = pendingWarnings();

  return e(
    "div",
    { style: { padding: "12px" } },
    e(
      "div",
      { style: box },
      e("strong", null, "V0.2.28 — Shared Allocation Group"),
      e(
        "p",
        null,
        "Select BOs at the same physical assembly location which will run sequentially. Order matters: the projected remaining quantity of a physical package is carried forward to the next BO."
      ),
      e(
        "p",
        null,
        "Actual InvenTree allocation remains BOM quantity only; BOM + expected spillage is reserved only for package-selection planning."
      )
    ),
    busy && !data ? e("div", { style: box }, "Loading Smart Allocation…") : null,
    data
      ? e(
          "div",
          { style: box },
          e("strong", null, "Sequence"),
          ...order.map((id, i) =>
            e(
              "div",
              {
                key: id,
                style: {
                  display: "flex",
                  gap: "6px",
                  alignItems: "center",
                  padding: "5px 0",
                },
              },
              e("span", { style: { minWidth: "28px" } }, `${i + 1}.`),
              e(
                "span",
                { style: { flex: 1 } },
                byId[id]?.url ? e("a", { href: byId[id].url }, byId[id].label) : (byId[id]?.label || `BO ${id}`),
                byId[id]?.part_detail?.label ? " — " : "",
                byId[id]?.part_detail?.label ? e("a", { href: byId[id].part_detail.url }, byId[id].part_detail.label) : null,
                id === buildId ? " (current BO)" : ""
              ),
              id !== buildId
                ? e(
                    "button",
                    { onClick: () => move(id, -1), disabled: busy || i <= 1 },
                    "↑"
                  )
                : null,
              id !== buildId
                ? e(
                    "button",
                    {
                      onClick: () => move(id, 1),
                      disabled: busy || i === order.length - 1,
                    },
                    "↓"
                  )
                : null,
              id !== buildId
                ? e(
                    "button",
                    { onClick: () => remove(id), disabled: busy },
                    "Remove"
                  )
                : null
            )
          ),
          e(
            "div",
            { style: { marginTop: "10px" } },
            e("strong", null, "Related Builds — Same Parent BO"),
            data.parent_id == null
              ? e("div", { style: { marginTop: "5px" } }, "Current BO has no parent BO.")
              : (data.related_builds || []).filter((b) => !order.includes(b.pk)).length
                ? e(
                    "div",
                    { style: { marginTop: "5px" } },
                    ...(data.related_builds || [])
                      .filter((b) => !order.includes(b.pk))
                      .map((b) =>
                        e(
                          "div",
                          { key: `related-${b.pk}`, style: { margin: "4px 0" } },
                          e(
                            "button",
                            { onClick: () => add(b.pk), disabled: busy },
                            "+ Add"
                          ),
                          " ",
                          b.url ? e("a", { href: b.url }, b.label) : b.label,
                          b.part_detail?.label ? " — " : "",
                          b.part_detail?.label ? e("a", { href: b.part_detail.url }, b.part_detail.label) : null,
                          ` • Qty ${b.quantity}`
                        )
                      )
                  )
                : e("div", { style: { marginTop: "5px" } }, "No other active BOs with the same parent.")
          ),
          e(
            "div",
            { style: { marginTop: "14px" } },
            e("strong", null, "Search Other Build Orders"),
            e("input", {
              value: search,
              onChange: (ev) => setSearch(ev.target.value),
              placeholder: "Search by BO reference, title, or part…",
              style: { display: "block", width: "100%", maxWidth: "620px", margin: "6px 0", padding: "6px" },
            }),
            search.trim().length < 1
              ? e("div", null, "Enter a search term to show additional active BOs.")
              : e(
                  "div",
                  { style: { maxHeight: "220px", overflow: "auto" } },
                  ...(data.other_builds || [])
                    .filter((b) => !order.includes(b.pk))
                    .filter((b) => {
                      const q = search.trim().toLowerCase();
                      return `${b.label} ${b.part || ""}`.toLowerCase().includes(q);
                    })
                    .slice(0, 50)
                    .map((b) =>
                      e(
                        "div",
                        { key: `other-${b.pk}`, style: { margin: "4px 0" } },
                        e(
                          "button",
                          { onClick: () => add(b.pk), disabled: busy },
                          "+ Add"
                        ),
                        " ",
                        b.url ? e("a", { href: b.url }, b.label) : b.label,
                        b.part_detail?.label ? " — " : "",
                        b.part_detail?.label ? e("a", { href: b.part_detail.url }, b.part_detail.label) : null,
                        ` • Qty ${b.quantity}`
                      )
                    )
                )
          ),
          e(
            "div",
            { style: { marginTop: "10px", display: "flex", gap: "8px" } },
            e(
              "button",
              { onClick: save, disabled: busy || hasStaged || !!editing || order.length === 0 },
              "Save Group + Sequence"
            ),
            e(
              "button",
              { onClick: analyze, disabled: busy || !!editing },
              busy ? "Working…" : "Analyze / Preview"
            )
          )
        )
      : null,
    !preview && msg ? e("div", { style: box }, msg) : null,
    commitResult
      ? e(
          "div",
          { style: box },
          e("strong", null, "Commit Complete"),
          e("div", null, commitResult.message || "Allocations created."),
          e("div", null, `Selected BOM lines: ${commitResult.selected_lines || 0} • Allocation records created/updated: ${commitResult.created_count || 0} • Not selected: ${commitResult.skipped_lines || 0}`),
          ...(commitResult.created || []).map((x) =>
            e("div", { key: `created-${x.pk}-${x.stock_id}`, style: { marginTop: "4px" } }, `${x.build} • ${x.part} • Stock #${x.stock_id}${x.batch_id ? ` • Batch: ${x.batch_id}` : ""} • Qty ${x.quantity}`)
          )
        )
      : null,
    preview
      ? e(
          "div",
          { key: previewRevision },
          e(
            "div",
            { style: box },
            e("strong", null, "Preview — select the allocations you want to commit"),
            e(
              "div",
              null,
              "Sequence: ",
              ...(preview.group || []).flatMap((x, i) => [
                i ? " → " : "",
                x.url ? e("a", { href: x.url, key: `bo-${x.pk}` }, x.label) : x.label,
                x.part?.label ? " — " : "",
                x.part?.label ? e("a", { href: x.part.url, key: `part-${x.pk}` }, x.part.label) : null,
              ])
            )
          ),
          section("Easy Allocations", preview.easy, "easy", "easy"),
          section("Stock Available for Manual Decision", preview.manual, "manual", "manual"),
          section("Variants Available — Review Required", preview.variant, "warning", "variant"),
          section("Spillage Warnings", preview.spillage, "warning", "spillage"),
          section("Location Warnings", preview.location, "warning", "location"),
          section("Multiple Stock Item Warnings", preview.multi, "warning", "multi"),
          section(
            "Insufficient Stock / No Automatic Allocation",
            preview.insufficient,
            "insufficient",
            "insufficient"
          ),
          e(
            "div",
            { style: box },
            e("strong", null, "Commit Selected Allocations"),
            warningReview.length ? e("div", { style: { margin: "8px 0" } },
              e("strong", null, `Selected allocations awaiting approval (${warningReview.length})`),
              e("ul", null, ...warningReview.map(({ section, row }) =>
                e("li", { key: row.commit_key },
                  e("label", null,
                    e("input", {
                      type: "checkbox",
                      disabled: busy || hasStaged || !!editing,
                      checked: false,
                      onChange: () => setApproved((current) => ({ ...current, [row.commit_key]: true })),
                    }),
                    ` Approve ${row.build} / ${row.part} — ${warningLabels[section]}`
                  ),
                  row.message ? e("div", null, row.message) : null,
                  row.stock_items?.length ? e("div", null, row.stock_items.map((item) =>
                    `Stock #${item.stock_id} × ${item.qty}`).join(", ")) : null
                )
              ))
            ) : null,
            e("div", { style: { margin: "8px 0" } },
              e("button", { onClick: () => refreshStaged(), disabled: busy || !hasStaged || !!editing },
                `Apply Staged Changes (${stagedKeys.length})`)
            ),
            msg ? e("div", {role:"alert", style:{border:"2px solid #b42318", padding:"10px", margin:"10px 0", fontWeight:600}}, msg) : null,
            e(
              "p",
              null,
              "Stage your manual decisions, then apply them together to update the preview. Approve selected warnings and use Commit Selected Allocations to write the batch."
            ),
            e(
              "button",
              {
                onClick: requestCommit,
                disabled: busy || hasStaged || !!editing || !commitUrl || !selectedKeys().length,
              },
              busy ? "Committing…" : "Commit Selected Allocations"
            )
          ),
    pendingConfirm
      ? e(
          "div",
          { style: { ...box, border: "2px solid #888", padding: "14px" } },
          e("strong", null, "Confirm Stock Allocation"),
          e("p", null, `You are about to create stock allocations for ${selectedKeys().length} selected BOM line(s). This will write allocations to InvenTree.`),
          e("p", null, "Only BOM allocation quantities are written; planned spillage remains planning-only. Continue?"),
          e("button", { onClick: () => setPendingConfirm(false), disabled: busy }, "Cancel"),
          e("button", { onClick: performCommit, disabled: busy, style: { marginLeft: "8px", fontWeight: 600 } }, "Confirm Commit")
        )
      : null
        )
      : null
  );
}

export function renderPanel(props) {
  if (!React?.createElement) return null;
  return React.createElement(SmartAllocationPanel, props);
}
