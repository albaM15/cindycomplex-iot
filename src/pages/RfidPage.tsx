import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { IconCard, IconRefresh, IconTrash } from '../components/Icons';
import { useToast } from '../components/Toaster';
import { useApp } from '../context/AppContext';
import type { AdminUser, RfidCard } from '../types';
import { formatShortDate } from '../utils/format';

const DEPARTMENTS = ['201', '301', '401'] as const;

export function RfidPage() {
  const { session, api } = useApp();
  const toast = useToast();

  const uidInputRef = useRef<HTMLInputElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  const [cards, setCards] = useState<RfidCard[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [togglingUid, setTogglingUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);

  // Filters (admin)
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Create form (admin)
  const [cardUid, setCardUid] = useState('');
  const [label, setLabel] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [departmentId, setDepartmentId] = useState('201');
  const [fieldErrors, setFieldErrors] = useState<{ cardUid?: string; label?: string }>({});
  const [error, setError] = useState('');

  const isAdmin = Boolean(session?.isAdmin);

  const loadData = useCallback(async () => {
    if (!api) return;
    setLoading(true);
    setError('');
    try {
      const [cardList, userList] = await Promise.all([
        api.getRfidCards(),
        isAdmin ? api.getAdminUsers().catch(() => []) : Promise.resolve([]),
      ]);
      setCards(cardList);
      setUsers(userList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No pudimos cargar las tarjetas de acceso.'
      );
    } finally {
      setLoading(false);
    }
  }, [api, isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const visibleCards = useMemo(() => {
    if (statusFilter === 'active') return cards.filter((c) => c.active);
    if (statusFilter === 'inactive') return cards.filter((c) => !c.active);
    return cards;
  }, [cards, statusFilter]);

  if (!api || !session) return null;

  const handleUserSelect = (uid: string) => {
    setSelectedUserId(uid);
    const found = users.find((u) => u.userId === uid);
    if (found?.departmentId) {
      setDepartmentId(found.departmentId);
    } else if (found?.role === 'admin') {
      setDepartmentId('admin');
    }
    if (found && !label.trim()) {
      setLabel(`Llave de ${found.name}`);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    const cleanUid = cardUid.trim().toUpperCase().replace(/[\s:-]+/g, '');
    const cleanLabel = label.trim();

    const errors: { cardUid?: string; label?: string } = {};
    if (!cleanUid) errors.cardUid = 'Ingresa el código de la tarjeta.';
    else if (!/^[0-9A-F]{8,20}$/.test(cleanUid))
      errors.cardUid = 'Usa solo caracteres hexadecimales (0-9, A-F), mínimo 8.';
    else if (cards.some((c) => c.cardUid === cleanUid))
      errors.cardUid = 'Esta tarjeta ya está registrada.';
    if (!cleanLabel) errors.label = 'Agrega un nombre para identificarla.';

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      if (errors.cardUid) uidInputRef.current?.focus();
      else if (errors.label) labelInputRef.current?.focus();
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const created = await api.createRfidCard({
        cardUid: cleanUid,
        label: cleanLabel,
        departmentId,
        userId: selectedUserId || undefined,
        active: true,
      });
      setCards((prev) => [created, ...prev.filter((c) => c.cardUid !== created.cardUid)]);
      setCardUid('');
      setLabel('');
      setSelectedUserId('');
      toast.success('Tarjeta registrada y sincronizada', {
        description: `“${created.label}” ya está activa en el controlador.`,
      });
    } catch (err) {
      toast.error('No pudimos registrar la tarjeta', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (card: RfidCard) => {
    if (!isAdmin) return;
    setTogglingUid(card.cardUid);
    try {
      const updated = await api.updateRfidCard(card.cardUid, { active: !card.active });
      setCards((prev) => prev.map((c) => (c.cardUid === card.cardUid ? updated : c)));
      toast.success(updated.active ? 'Tarjeta activada' : 'Tarjeta desactivada', {
        description: `“${updated.label}” (${updated.cardUid}) sincronizada con la puerta.`,
      });
    } catch (err) {
      toast.error('No pudimos actualizar la tarjeta', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTogglingUid(null);
    }
  };

  const handleDelete = async (card: RfidCard) => {
    if (!isAdmin) return;
    setDeletingUid(card.cardUid);
    try {
      await api.deleteRfidCard(card.cardUid);
      setCards((prev) => prev.filter((c) => c.cardUid !== card.cardUid));
      setConfirmDeleteUid(null);
      toast.success('Tarjeta eliminada', { description: `“${card.label}” ya no tiene acceso.` });
    } catch (err) {
      toast.error('No pudimos eliminar la tarjeta', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingUid(null);
    }
  };

  return (
    <div className="stack-6">
      <div className="page-header">
        <div>
          <div className="page-eyebrow tabular">
            {isAdmin ? 'Base de datos RFID · Administración' : `Departamento ${session.department || '—'}`}
          </div>
          <h1 className="page-title">Tarjetas de acceso</h1>
          <p className="page-subtitle">
            {isAdmin
              ? 'Agrega, asigna a residentes, activa/desactiva o elimina tarjetas RFID. Los cambios se sincronizan automáticamente con el ESP32.'
              : 'Consulta tus tarjetas RFID autorizadas. Si necesitas agregar o desactivar una llave, contacta a administración.'}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void loadData()}
          disabled={loading}
        >
          <IconRefresh width={15} height={15} className={loading ? 'spin' : undefined} />
          Actualizar
        </button>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={() => void loadData()}>
            Reintentar
          </button>
        </div>
      )}

      <div className={isAdmin ? 'grid-asymmetric' : 'stack-4'}>
        {/* Card List */}
        <section className="card stack-4">
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 className="card-title">
                {isAdmin ? 'Todas las tarjetas' : 'Tus tarjetas'}{' '}
                <span className="tabular">({visibleCards.length})</span>
              </h2>
              <p className="card-desc">
                {isAdmin
                  ? 'Solo las tarjetas activas pueden abrir la puerta principal.'
                  : 'Tarjetas vinculadas a tu cuenta o departamento.'}
              </p>
            </div>
            {isAdmin && (
              <div className="chip-tabs" role="tablist">
                {[
                  { key: 'all', label: `Todas (${cards.length})` },
                  { key: 'active', label: `Activas (${cards.filter((c) => c.active).length})` },
                  { key: 'inactive', label: `Inactivas (${cards.filter((c) => !c.active).length})` },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === f.key}
                    className={`chip-tab${statusFilter === f.key ? ' active' : ''}`}
                    onClick={() => setStatusFilter(f.key as 'all' | 'active' | 'inactive')}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {loading && cards.length === 0 ? (
            <div className="stack-3">
              <div className="skeleton" style={{ height: 56 }} />
              <div className="skeleton" style={{ height: 56 }} />
            </div>
          ) : visibleCards.length === 0 ? (
            <div className="empty-state">
              <div className="icon-chip">
                <IconCard width={20} height={20} />
              </div>
              <p className="empty-text">
                {isAdmin
                  ? 'No hay tarjetas en este filtro. Registra una desde el formulario.'
                  : 'Aún no tienes tarjetas asignadas.'}
              </p>
            </div>
          ) : (
            <div className="data-list">
              {visibleCards.map((card, index) => {
                const confirming = confirmDeleteUid === card.cardUid;
                const deleting = deletingUid === card.cardUid;
                const toggling = togglingUid === card.cardUid;

                return (
                  <div
                    key={card.cardUid}
                    className={`data-row list-enter${deleting ? ' is-removing' : ''}`}
                    style={{ animationDelay: `${Math.min(index, 8) * 35}ms`, gap: 12, flexWrap: 'wrap' }}
                  >
                    <div className="row min-w-0" style={{ gap: 12, flex: 1 }}>
                      <div className={`icon-chip${card.active ? ' accent' : ''}`}>
                        <IconCard width={18} height={18} />
                      </div>
                      <div className="min-w-0">
                        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <span className="truncate" style={{ fontWeight: 600, fontSize: 14 }}>
                            {card.label}
                          </span>
                          <span className={`badge ${card.active ? 'badge-ok' : 'badge-warn'}`}>
                            {card.active ? 'Activa' : 'Inactiva'}
                          </span>
                          {card.departmentId && (
                            <span className="badge tabular">
                              {card.departmentId === 'admin' ? 'Admin' : `Dpto. ${card.departmentId}`}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                          <span className="mono" translate="no">
                            {card.cardUid}
                          </span>
                          {card.userName ? ` · Asignada a ${card.userName}` : ' · Sin usuario asignado'}
                          {card.createdAt ? ` · ${formatShortDate(card.createdAt)}` : ''}
                        </div>
                      </div>
                    </div>

                    {isAdmin && (
                      <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${card.active ? 'btn-ghost' : 'btn-primary'}`}
                          disabled={toggling || deleting}
                          onClick={() => void handleToggleActive(card)}
                        >
                          {toggling && <span className="spinner" aria-hidden="true" />}
                          {card.active ? 'Desactivar' : 'Activar'}
                        </button>

                        {confirming ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={deleting}
                              onClick={() => void handleDelete(card)}
                            >
                              {deleting && <span className="spinner" aria-hidden="true" />}
                              Confirmar
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={deleting}
                              onClick={() => setConfirmDeleteUid(null)}
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ color: 'var(--status-danger)' }}
                            onClick={() => setConfirmDeleteUid(card.cardUid)}
                            aria-label={`Eliminar tarjeta ${card.label}`}
                          >
                            <IconTrash width={15} height={15} />
                            Eliminar
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Register Form (Admin Only) */}
        {isAdmin && (
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Agregar tarjeta</h2>
                <p className="card-desc">
                  Vincula una tarjeta RFID a un usuario y departamento.
                </p>
              </div>
            </div>

            <form onSubmit={handleCreate} noValidate className="stack-4">
              <div className="field">
                <label htmlFor="cardUid">Código UID de la tarjeta</label>
                <input
                  ref={uidInputRef}
                  id="cardUid"
                  name="cardUid"
                  className="input mono"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="80E7ECDB"
                  value={cardUid}
                  onChange={(e) => {
                    setCardUid(e.target.value);
                    if (fieldErrors.cardUid) {
                      setFieldErrors((prev) => ({ ...prev, cardUid: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.cardUid)}
                  disabled={submitting}
                />
                {fieldErrors.cardUid ? (
                  <span className="field-error" role="alert">
                    {fieldErrors.cardUid}
                  </span>
                ) : (
                  <span className="field-hint">
                    Hexadecimal (8–20 caracteres), ej. <span className="mono">80E7ECDB</span>.
                  </span>
                )}
              </div>

              <div className="field">
                <label htmlFor="cardUser">Asignar a usuario</label>
                <select
                  id="cardUser"
                  className="input"
                  value={selectedUserId}
                  onChange={(e) => handleUserSelect(e.target.value)}
                  disabled={submitting}
                >
                  <option value="">Sin usuario específico</option>
                  {users.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.name} ({u.departmentId ? `Dpto. ${u.departmentId}` : 'Admin'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="cardDept">Departamento</label>
                <select
                  id="cardDept"
                  className="input"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  disabled={submitting}
                >
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      Departamento {d}
                    </option>
                  ))}
                  <option value="admin">Administración</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="cardLabel">Nombre / Etiqueta</label>
                <input
                  ref={labelInputRef}
                  id="cardLabel"
                  name="cardLabel"
                  className="input"
                  type="text"
                  placeholder="Llave principal…"
                  value={label}
                  onChange={(e) => {
                    setLabel(e.target.value);
                    if (fieldErrors.label) {
                      setFieldErrors((prev) => ({ ...prev, label: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.label)}
                  disabled={submitting}
                />
                {fieldErrors.label && (
                  <span className="field-error" role="alert">
                    {fieldErrors.label}
                  </span>
                )}
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
                style={{ width: '100%' }}
              >
                {submitting && <span className="spinner" aria-hidden="true" />}
                Agregar tarjeta
              </button>
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
