import { useState } from "react";
import { records } from "../api";
import { useApp } from "../context";
import type { Project } from "../types";
import { fmtDate } from "../utils";
import { confirmDelete } from "../confirm";
import Modal from "../components/Modal";
import RecordForm, { type Field } from "../components/RecordForm";
import { Badge, Empty, PageHeader, RowActions } from "../components/ui";

const FIELDS: Field[] = [
  { name: "name", label: "Project name", required: true, placeholder: "e.g. Upper Khola Hydropower Project" },
  { name: "capacityMW", label: "Installed capacity (MW)", type: "number", min: 0 },
  { name: "location", label: "Location (district / municipality)" },
  { name: "river", label: "River" },
  { name: "developer", label: "Developer / company" },
  {
    name: "status",
    label: "Status",
    type: "select",
    options: ["Planning", "Under construction", "Operational", "On hold"].map((s) => ({ value: s, label: s })),
  },
  { name: "startDate", label: "Construction start", type: "date" },
  { name: "codDate", label: "Required COD", type: "date" },
  { name: "description", label: "Description", type: "textarea" },
];

export default function Projects() {
  const { projects, project, setProjectId, reloadProjects, navigate } = useApp();
  const [editing, setEditing] = useState<Project | "new" | null>(projects.length ? null : "new");

  const save = async (v: Partial<Project>) => {
    if (editing === "new") {
      const p = await records.create("projects", v);
      setProjectId(p.id);
    } else if (editing) {
      await records.update("projects", editing.id, v);
    }
    await reloadProjects();
    setEditing(null);
  };

  const del = async (p: Project) => {
    const ok = await confirmDelete(
      `project “${p.name}”`,
      "This also deletes ALL its licences, contractors, bills, running bills, tasks and documents. This cannot be undone.",
    );
    if (!ok) return;
    await records.remove("projects", p.id);
    await reloadProjects();
  };

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle="Each hydropower project has its own licences, contractors, bills, progress and documents."
        actions={
          <button className="btn primary" onClick={() => setEditing("new")}>
            + New project
          </button>
        }
      />
      {!projects.length ? (
        <Empty>No projects yet. Create your first hydropower project to get started.</Empty>
      ) : (
        <div className="card-grid">
          {projects.map((p) => (
            <div key={p.id} className={`card project-card ${project?.id === p.id ? "selected" : ""}`}>
              <div className="card-head">
                <h3>{p.name}</h3>
                {p.status && <Badge tone={p.status === "Operational" ? "good" : p.status === "On hold" ? "warning" : "info"}>{p.status}</Badge>}
              </div>
              <dl className="kv">
                <dt>Capacity</dt>
                <dd>{p.capacityMW ? `${p.capacityMW} MW` : "—"}</dd>
                <dt>Location</dt>
                <dd>{p.location || "—"}</dd>
                <dt>River</dt>
                <dd>{p.river || "—"}</dd>
                <dt>Developer</dt>
                <dd>{p.developer || "—"}</dd>
                <dt>Start → COD</dt>
                <dd>
                  {fmtDate(p.startDate)} → {fmtDate(p.codDate)}
                </dd>
              </dl>
              {p.description && <p className="muted small">{p.description}</p>}
              <div className="card-foot">
                <button
                  className="btn small primary"
                  onClick={() => {
                    setProjectId(p.id);
                    navigate("dashboard");
                  }}
                >
                  Open
                </button>
                <RowActions onEdit={() => setEditing(p)} onDelete={() => del(p)} />
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <Modal title={editing === "new" ? "New project" : `Edit ${editing.name}`} onClose={() => setEditing(null)}>
          <RecordForm
            fields={FIELDS}
            initial={editing === "new" ? { status: "Under construction" } : editing}
            onSubmit={(v) => save(v as Partial<Project>)}
            onCancel={() => setEditing(null)}
          />
        </Modal>
      )}
    </>
  );
}
