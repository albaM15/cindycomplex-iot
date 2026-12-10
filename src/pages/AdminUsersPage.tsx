import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { IconBuilding, IconCard, IconRefresh, IconShield, IconTrash, IconUser } from '../components/Icons';
import { useToast } from '../components/Toaster';
import { useApp } from '../context/AppContext';
import type { AdminUser, UserRole } from '../types';
import { formatShortDate } from '../utils/format';

const DEPARTMENTS = ['201', '301', '401'] as const;

function generatePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const pick = (s: string) => s[Math.floor(Math.random() * s.length)];
  return (
    pick(upper) +
    pick(upper) +
    pick(lower) +
    pick(lower) +
    pick(lower) +
    pick(digits) +
    pick(digits) +
    pick(digits) +
    pick(lower) +
    pick(upper)
  );
}

export function AdminUsersPage() {
  const { session, api } = useApp();
  const toast = useToast();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('all');

  // Create form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState(() => generatePassword());
  const [role, setRole] = useState<UserRole>('resident');
  const [departmentId, setDepartmentId] = useState<string>('201');
  const [cardUid, setCardUid] = useState('');
  const [cardLabel, setCardLabel] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit / delete state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDept, setEditDept] = useState('201');
  const [editRole, setEditRole] = useState<UserRole>('resident');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    if (!api) return;
    setLoading(true);
    setError('');
    try {
      const list = await api.getAdminUsers();
      setUsers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos cargar los usuarios.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const countsByDept = useMemo(() => {
    const map: Record<string, number> = { '201': 0, '301': 0, '401': 0, admin: 0 };
    for (const u of users) {
      if (u.role === 'admin') map.admin += 1;
      if (u.departmentId && map[u.departmentId] !== undefined) {
        map[u.departmentId] += 1;
      }
    }
    return map;
  }, [users]);

  const visibleUsers = useMemo(() => {
    if (deptFilter === 'all') return users;
    if (deptFilter === 'admin') return users.filter((u) => u.role === 'admin');
    return users.filter((u) => u.departmentId === deptFilter);
  }, [users, deptFilter]);

  if (!api || !session || !session.isAdmin) return null;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanUid = cardUid.trim().toUpperCase().replace(/[\s:-]+/g, '');

    if (!cleanName || !cleanEmail || !password) {
      toast.error('Completa nombre, correo y contraseña.');
      return;
    }
    if (cleanUid && !/^[0-9A-F]{8,20}$/.test(cleanUid)) {
      toast.error('El código RFID debe ser hexadecimal (8 a 20 caracteres).');
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.createAdminUser({
        name: cleanName,
        email: cleanEmail,
        password,
        role,
        departmentId: role === 'admin' && !departmentId ? '' : departmentId,
        cardUid: cleanUid || undefined,
        cardLabel: cardLabel.trim() || undefined,
      });
      setUsers((prev) => [created, ...prev]);
      toast.success('Usuario creado', {
        description: `${created.name} (${created.email})${
          cleanUid ? ` con tarjeta ${cleanUid}` : ''
        }`,
      });
      setName('');
      setEmail('');
      setPassword(generatePassword());
      setCardUid('');
      setCardLabel('');
    } catch (err) {
      toast.error('No se pudo crear el usuario', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (u: AdminUser) => {
    setEditingId(u.userId);
    setEditName(u.name);
    setEditDept(u.departmentId || '201');
    setEditRole(u.role);
  };

  const handleSaveEdit = async (userId: string) => {
    if (!editName.trim()) {
      toast.error('El nombre no puede estar vacío.');
      return;
    }
    setSavingEdit(true);
    try {
      await api.updateAdminUser(userId, {
        name: editName.trim(),
        departmentId: editRole === 'admin' && !editDept ? '' : editDept,
        role: editRole,
      });
      setEditingId(null);
      toast.success('Usuario actualizado');
      await loadUsers();
    } catch (err) {
      toast.error('No se pudo actualizar', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (u: AdminUser) => {
    setDeletingId(u.userId);
    try {
      await api.deleteAdminUser(u.userId);
      setUsers((prev) => prev.filter((item) => item.userId !== u.userId));
      setConfirmDeleteId(null);
      toast.success('Usuario eliminado', {
        description: `Se eliminó ${u.email} y se desactivaron sus tarjetas.`,
      });
    } catch (err) {
      toast.error('No se pudo eliminar', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="stack-6">
      <div className="page-header">
        <div>
          <div className="page-eyebrow">Administración</div>
          <h1 className="page-title">Usuarios y departamentos</h1>
          <p className="page-subtitle">
            Agrega residentes a los departamentos (sin límite de usuarios por departamento) y asígnales su tarjeta RFID.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void loadUsers()}
          disabled={loading}
        >
          <IconRefresh width={15} height={15} className={loading ? 'spin' : undefined} />
          Actualizar
        </button>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={() => void loadUsers()}>
            Reintentar
          </button>
        </div>
      )}

      {/* Department summary strip */}
      <div className="grid-controls" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        {DEPARTMENTS.map((dept) => (
          <div key={dept} className="card" style={{ padding: 16 }}>
            <div className="row-between">
              <span className="stat-label">Dpto. {dept}</span>
              <IconBuilding width={16} height={16} style={{ color: 'var(--text-secondary)' }} />
            </div>
            <div className="kpi tabular" style={{ marginTop: 6 }}>
              {countsByDept[dept]}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {countsByDept[dept] === 1 ? 'residente' : 'residentes'}
            </div>
          </div>
        ))}
        <div className="card" style={{ padding: 16 }}>
          <div className="row-between">
            <span className="stat-label">Administradores</span>
            <IconShield width={16} height={16} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="kpi tabular" style={{ marginTop: 6 }}>
            {countsByDept.admin}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>con acceso total</div>
        </div>
      </div>

      <div className="grid-asymmetric">
        {/* Users List */}
        <section className="card stack-4">
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 className="card-title">
                Usuarios registrados <span className="tabular">({visibleUsers.length})</span>
              </h2>
              <p className="card-desc">Solo el administrador puede crear o eliminar cuentas.</p>
            </div>
            <div className="chip-tabs" role="tablist" aria-label="Filtrar por departamento">
              {[
                { key: 'all', label: 'Todos' },
                { key: '201', label: 'Dpto. 201' },
                { key: '301', label: 'Dpto. 301' },
                { key: '401', label: 'Dpto. 401' },
                { key: 'admin', label: 'Admins' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={deptFilter === tab.key}
                  className={`chip-tab${deptFilter === tab.key ? ' active' : ''}`}
                  onClick={() => setDeptFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading && users.length === 0 ? (
            <div className="stack-3">
              <div className="skeleton" style={{ height: 64 }} />
              <div className="skeleton" style={{ height: 64 }} />
            </div>
          ) : visibleUsers.length === 0 ? (
            <div className="empty-state">
              <div className="icon-chip">
                <IconUser width={20} height={20} />
              </div>
              <p className="empty-text">No hay usuarios en este filtro.</p>
            </div>
          ) : (
            <div className="data-list">
              {visibleUsers.map((u) => {
                const isEditing = editingId === u.userId;
                const isConfirming = confirmDeleteId === u.userId;
                const isDeleting = deletingId === u.userId;
                const isSelf = u.userId === session.sub;

                return (
                  <div key={u.userId} className="data-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                    {isEditing ? (
                      <div className="stack-3">
                        <div className="grid-controls">
                          <div className="field">
                            <label>Nombre</label>
                            <input
                              className="input"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              disabled={savingEdit}
                            />
                          </div>
                          <div className="field">
                            <label>Rol</label>
                            <select
                              className="input"
                              value={editRole}
                              onChange={(e) => setEditRole(e.target.value as UserRole)}
                              disabled={savingEdit || isSelf}
                            >
                              <option value="resident">Residente</option>
                              <option value="admin">Administrador</option>
                            </select>
                          </div>
                          <div className="field">
                            <label>Departamento</label>
                            <select
                              className="input"
                              value={editDept}
                              onChange={(e) => setEditDept(e.target.value)}
                              disabled={savingEdit}
                            >
                              {editRole === 'admin' && <option value="">Sin departamento (solo admin)</option>}
                              {DEPARTMENTS.map((d) => (
                                <option key={d} value={d}>
                                  Departamento {d}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="row" style={{ gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={savingEdit}
                            onClick={() => void handleSaveEdit(u.userId)}
                          >
                            Guardar
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={savingEdit}
                            onClick={() => setEditingId(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
                        <div className="row min-w-0" style={{ gap: 12, flex: 1 }}>
                          <div className={`icon-chip${u.role === 'admin' ? ' accent' : ''}`}>
                            {u.role === 'admin' ? <IconShield width={18} height={18} /> : <IconUser width={18} height={18} />}
                          </div>
                          <div className="min-w-0">
                            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 600, fontSize: 14 }}>{u.name || 'Sin nombre'}</span>
                              {u.role === 'admin' ? (
                                <span className="badge badge-accent">Admin</span>
                              ) : (
                                <span className="badge tabular">Dpto. {u.departmentId || '—'}</span>
                              )}
                              {u.role === 'admin' && u.departmentId && (
                                <span className="badge tabular">Dpto. {u.departmentId}</span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                              {u.email}
                              {u.createdAt ? ` · Creado el ${formatShortDate(u.createdAt)}` : ''}
                            </div>
                            {u.cards.length > 0 && (
                              <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                                {u.cards.map((c) => (
                                  <span
                                    key={c.cardUid}
                                    className={`badge ${c.active ? 'badge-ok' : 'badge-warn'}`}
                                    style={{ fontSize: 11 }}
                                  >
                                    <IconCard width={12} height={12} />
                                    <span className="mono">{c.cardUid}</span>
                                    {!c.active && ' (Inactiva)'}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => startEdit(u)}
                          >
                            Editar
                          </button>
                          {!isSelf &&
                            (isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  disabled={isDeleting}
                                  onClick={() => void handleDelete(u)}
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancelar
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ color: 'var(--status-danger)' }}
                                onClick={() => setConfirmDeleteId(u.userId)}
                              >
                                <IconTrash width={15} height={15} />
                                Eliminar
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Create User Form */}
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Agregar usuario</h2>
              <p className="card-desc">
                Crea la cuenta en Cognito, asígnala a un departamento y opcionalmente vincúlale una tarjeta RFID.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreate} className="stack-4">
            <div className="field">
              <label htmlFor="newUserName">Nombre completo</label>
              <input
                id="newUserName"
                className="input"
                type="text"
                placeholder="Ej. María López"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="newUserEmail">Correo electrónico</label>
              <input
                id="newUserEmail"
                className="input"
                type="email"
                placeholder="maria@edificio.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
                required
              />
            </div>

            <div className="field">
              <div className="row-between">
                <label htmlFor="newUserPass">Contraseña inicial</label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '2px 8px', fontSize: 12 }}
                  onClick={() => setPassword(generatePassword())}
                >
                  Generar
                </button>
              </div>
              <input
                id="newUserPass"
                className="input mono"
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                required
              />
              <span className="field-hint">Mínimo 8 caracteres, con mayúscula, minúscula y número.</span>
            </div>

            <div className="grid-controls">
              <div className="field">
                <label htmlFor="newUserRole">Rol</label>
                <select
                  id="newUserRole"
                  className="input"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  disabled={submitting}
                >
                  <option value="resident">Residente</option>
                  <option value="admin">Administrador</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="newUserDept">Departamento</label>
                <select
                  id="newUserDept"
                  className="input"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  disabled={submitting}
                >
                  {role === 'admin' && <option value="">Sin departamento</option>}
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      Dpto. {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }} className="stack-3">
              <div style={{ fontSize: 13, fontWeight: 600 }}>Tarjeta RFID (opcional)</div>
              <div className="field">
                <label htmlFor="newUserCardUid">Código UID de tarjeta</label>
                <input
                  id="newUserCardUid"
                  className="input mono"
                  type="text"
                  placeholder="Ej. 80E7ECDB"
                  value={cardUid}
                  onChange={(e) => setCardUid(e.target.value)}
                  disabled={submitting}
                />
              </div>
              {cardUid.trim() && (
                <div className="field">
                  <label htmlFor="newUserCardLabel">Etiqueta de tarjeta</label>
                  <input
                    id="newUserCardLabel"
                    className="input"
                    type="text"
                    placeholder="Ej. Llave personal"
                    value={cardLabel}
                    onChange={(e) => setCardLabel(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{ width: '100%' }}
            >
              {submitting && <span className="spinner" aria-hidden="true" />}
              Crear usuario
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
