'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BellRing,
  BookOpen,
  Building2,
  Boxes,
  Calculator,
  Check,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  HardDrive,
  HelpCircle,
  LayoutGrid,
  List,
  LogOut,
  MapPin,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Truck,
  User,
  Users,
  UtensilsCrossed,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import {
  ROLE_LABELS,
  calculateOrderTotalCents,
  formatMxn,
  resolveMemberAllowedViews,
  sessionHasAction,
  type AppliedBenefit,
  type UserViewKey,
  type AreaId,
  type DiningTable,
  type FloorDataSource,
  type FloorState,
  type ProductCatalogItem,
  type SessionContext,
  type TableShape,
  type TableSize,
  type TableStatus,
} from '@mesa-norte/contracts';
import { defaultFloorDataSource } from '@/lib/floor-data-source';
import {
  addProductToTable,
  applyBenefitToTable,
  changeOrderItemQuantity,
  countTablesByStatus,
  createArea,
  createTableAtCell,
  deleteArea,
  deleteFreeTable,
  getAttentionTables,
  getNextAvailableTableNumber,
  moveTableToCell,
  openTable,
  releaseTableToFree,
  removeBenefitFromTable,
  removeOrderItem,
  reopenTableToOccupied,
  requestCheck,
  updateOrderItemNote,
  updateTableConfig,
  updateTableGuests,
} from '@/lib/floor-actions';
import { TABLE_STATUS_META } from './status-meta';
import { TableCard } from './TableCard';
import { AttentionPanel } from './AttentionPanel';
import { TableDetailPanel } from './TableDetailPanel';
import { FloorGridCanvas, type SelectedEmptyCell } from './FloorGridCanvas';
import { TableConfigPanel } from './TableConfigPanel';
import { GuideModal, NewAreaModal, ResetConfirmModal } from './DemoModals';

interface FloorWorkspaceProps {
  dataSource?: FloorDataSource;
  /** Cuando está presente, opera en modo autenticado persistente contra /api/v1 */
  authSession?: SessionContext;
  activeBranchId?: string;
  initialFloorState?: FloorState;
  onPersistFloor?: (next: FloorState) => Promise<void> | void;
  onSwitchBranch?: (branchId: string) => void;
  onLogout?: () => void;
}

type ZoneFilter = AreaId | 'todas';
type StatusFilter = 'todos' | TableStatus;
type ViewMode = 'plano' | 'lista';

export function FloorWorkspace({
  dataSource = defaultFloorDataSource,
  authSession,
  activeBranchId,
  initialFloorState,
  onPersistFloor,
  onSwitchBranch,
  onLogout,
}: FloorWorkspaceProps) {
  const isAuthenticated = Boolean(authSession);
  const canManageAdmin =
    authSession?.role === 'owner' || authSession?.role === 'manager';
  const allowedViews = useMemo(
    () =>
      authSession
        ? resolveMemberAllowedViews(authSession.role, authSession.allowedViews)
        : [],
    [authSession],
  );
  const canView = useCallback(
    (key: UserViewKey) => !isAuthenticated || allowedViews.includes(key),
    [isAuthenticated, allowedViews],
  );
  const hasAnyAdminView =
    canView('productos') ||
    canView('inventario') ||
    canView('finanzas') ||
    canView('pagos_cfdi') ||
    canView('rh');
  const isHrModuleEnabled =
    !authSession?.enabledModules ||
    authSession.enabledModules.includes('rh.base');

  const [floorState, setFloorState] = useState<FloorState | null>(
    initialFloorState ?? null,
  );
  const [activeArea, setActiveArea] = useState<ZoneFilter>(
    initialFloorState?.areas[0]?.id ?? 'salon',
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('plano');
  const [isEditMode, setIsEditMode] = useState(false);
  const [movingTableId, setMovingTableId] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedEmptyCell, setSelectedEmptyCell] = useState<SelectedEmptyCell | null>(
    null,
  );
  const [draftPreview, setDraftPreview] = useState<{
    number: string;
    shape: TableShape;
  } | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isMobileAttentionOpen, setIsMobileAttentionOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [dismissedCashNotice, setDismissedCashNotice] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showNewAreaModal, setShowNewAreaModal] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Carga inicial desde la fuente local intercambiable (solo en modo demo) o prop autenticado
  useEffect(() => {
    if (isAuthenticated && initialFloorState) {
      setFloorState(initialFloorState);
      setActiveArea(initialFloorState.areas[0]?.id ?? 'todas');
      setSelectedTableId(null);
      setSelectedEmptyCell(null);
      setDraftPreview(null);
      setSearchQuery('');
      setStatusFilter('todos');
      setIsEditMode(false);
    } else if (!isAuthenticated) {
      const loaded = dataSource.load();
      setFloorState(loaded);
    }

    // En celular (< 768px) lista por defecto; barra lateral siempre expandida con nombres visibles
    if (typeof window !== 'undefined') {
      if (window.innerWidth < 768) {
        setViewMode('lista');
      }
    }
  }, [dataSource, isAuthenticated, initialFloorState]);

  // Cierre de drawer con tecla Escape
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showResetModal && !showGuideModal) {
        setIsDrawerOpen(false);
        setIsMobileAttentionOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showResetModal, showGuideModal]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const commitState = useCallback(
    (next: FloorState) => {
      setFloorState(next);
      if (isAuthenticated && onPersistFloor) {
        void onPersistFloor(next);
      } else {
        dataSource.save(next);
      }
    },
    [dataSource, isAuthenticated, onPersistFloor],
  );

  const areaNameMap = useMemo(() => {
    const map = new Map<AreaId, string>();
    if (!floorState) return map;
    for (const area of floorState.areas) {
      map.set(area.id, area.name);
    }
    return map;
  }, [floorState]);

  const allCounts = useMemo(
    () => (floorState ? countTablesByStatus(floorState.tables, 'todas') : null),
    [floorState],
  );

  const areaCounts = useMemo(
    () => (floorState ? countTablesByStatus(floorState.tables, activeArea) : null),
    [floorState, activeArea],
  );

  const attentionCount = useMemo(
    () => (floorState ? getAttentionTables(floorState.tables).length : 0),
    [floorState],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesSearch = useCallback(
    (table: DiningTable) => {
      if (!normalizedQuery) return true;
      const numStr = String(table.number);
      const mesaLabel = `mesa ${table.number}`;
      const waiter = (table.waiterName ?? '').toLowerCase();
      const guest = (table.reservation?.guestName ?? '').toLowerCase();
      return (
        numStr === normalizedQuery ||
        numStr.includes(normalizedQuery) ||
        mesaLabel.includes(normalizedQuery) ||
        waiter.includes(normalizedQuery) ||
        guest.includes(normalizedQuery)
      );
    },
    [normalizedQuery],
  );

  // Mesas visibles en la zona y filtro actual
  const visibleTables = useMemo(() => {
    if (!floorState) return [];
    return floorState.tables.filter((table) => {
      const inArea = activeArea === 'todas' || table.areaId === activeArea;
      const inStatus = statusFilter === 'todos' || table.status === statusFilter;
      return inArea && inStatus && matchesSearch(table);
    });
  }, [floorState, activeArea, statusFilter, matchesSearch]);

  // Coincidencias en OTRA zona cuando el usuario busca un número (ej. buscar 10 desde Salón)
  const crossZoneMatches = useMemo(() => {
    if (!floorState || !normalizedQuery || activeArea === 'todas') return [];
    return floorState.tables.filter(
      (table) => table.areaId !== activeArea && matchesSearch(table),
    );
  }, [floorState, normalizedQuery, activeArea, matchesSearch]);

  const selectedTable = useMemo(() => {
    if (!floorState || !selectedTableId) return null;
    return floorState.tables.find((t) => t.id === selectedTableId) ?? null;
  }, [floorState, selectedTableId]);

  const handleSelectTable = useCallback((table: DiningTable) => {
    setSelectedEmptyCell(null);
    setDraftPreview(null);
    setSelectedTableId(table.id);
    setIsDrawerOpen(true);
    setIsMobileAttentionOpen(false);
  }, []);

  const handleSelectEmptyCell = useCallback(
    (cell: SelectedEmptyCell) => {
      if (movingTableId && floorState) {
        const res = moveTableToCell(
          floorState,
          movingTableId,
          cell.gridCol,
          cell.gridRow,
        );
        if (!res.ok || !res.data) {
          showToast(res.error ?? 'No se pudo mover la mesa.');
        } else {
          commitState(res.data);
          showToast(`Mesa movida a fila ${cell.gridRow}, columna ${cell.gridCol}.`);
        }
        setMovingTableId(null);
        return;
      }
      setSelectedTableId(null);
      setSelectedEmptyCell(cell);
      setIsDrawerOpen(true);
      setIsMobileAttentionOpen(false);
    },
    [movingTableId, floorState, commitState, showToast],
  );

  const handleMoveTableByKey = useCallback(
    (table: DiningTable, dCol: number, dRow: number) => {
      if (!floorState) return;
      const res = moveTableToCell(
        floorState,
        table.id,
        table.gridCol + dCol,
        table.gridRow + dRow,
      );
      if (res.ok && res.data) {
        commitState(res.data);
        showToast(
          `Mesa ${table.number} movida a fila ${table.gridRow + dRow}, col. ${table.gridCol + dCol}.`,
        );
      }
    },
    [floorState, commitState, showToast],
  );

  const handleCreateTable = useCallback(
    (data: {
      number: number;
      areaId: AreaId;
      shape: TableShape;
      size: TableSize;
    }): string | null => {
      if (!floorState || !selectedEmptyCell) return 'Casilla no seleccionada.';
      const res = createTableAtCell(floorState, {
        ...data,
        areaId: selectedEmptyCell.areaId,
        gridCol: selectedEmptyCell.gridCol,
        gridRow: selectedEmptyCell.gridRow,
      });
      if (!res.ok || !res.data) return res.error ?? 'No se pudo crear la mesa.';
      commitState(res.data.state);
      setSelectedEmptyCell(null);
      setDraftPreview(null);
      setSelectedTableId(res.data.created.id);
      showToast(
        `Mesa ${res.data.created.number} (${data.shape === 'round' ? 'Redonda' : 'Cuadrada'}) agregada al plano.`,
      );
      return null;
    },
    [floorState, selectedEmptyCell, commitState, showToast],
  );

  const handleUpdateTableConfig = useCallback(
    (data: {
      number: number;
      areaId: AreaId;
      shape: TableShape;
      size: TableSize;
    }): string | null => {
      if (!floorState || !selectedTableId) return 'Mesa no seleccionada.';
      const res = updateTableConfig(floorState, selectedTableId, data);
      if (!res.ok || !res.data) return res.error ?? 'No se pudo actualizar la mesa.';
      commitState(res.data);
      showToast(`Mesa ${data.number} actualizada.`);
      return null;
    },
    [floorState, selectedTableId, commitState, showToast],
  );

  const handleDeleteTable = useCallback(
    (tableId: string): string | null => {
      if (!floorState) return 'Estado no disponible.';
      const res = deleteFreeTable(floorState, tableId);
      if (!res.ok || !res.data) return res.error ?? 'No se pudo eliminar la mesa.';
      commitState(res.data);
      setSelectedTableId(null);
      setIsDrawerOpen(false);
      showToast('Mesa eliminada del plano.');
      return null;
    },
    [floorState, commitState, showToast],
  );

  const handleCreateArea = useCallback(
    (name: string): string | null => {
      if (!floorState) return 'Estado no disponible.';
      const res = createArea(floorState, name);
      if (!res.ok || !res.data) return res.error ?? 'No se pudo crear la sala.';
      commitState(res.data.state);
      setShowNewAreaModal(false);
      setActiveArea(res.data.area.id);
      setStatusFilter('todos');
      setSearchQuery('');
      setViewMode('plano');
      setIsEditMode(true);
      setSelectedTableId(null);
      setSelectedEmptyCell(null);
      showToast(`Sala «${res.data.area.name}» creada. Toca cualquier cuadro (+) para agregar mesas.`);
      return null;
    },
    [floorState, commitState, showToast],
  );

  const handleDeleteArea = useCallback(
    (areaId: AreaId) => {
      if (!floorState) return;
      const res = deleteArea(floorState, areaId);
      if (!res.ok || !res.data) {
        showToast(res.error ?? 'No se pudo eliminar la sala.');
        return;
      }
      commitState(res.data);
      setActiveArea(res.data.areas[0]?.id ?? 'todas');
      setSelectedTableId(null);
      setSelectedEmptyCell(null);
      showToast('Sala eliminada del plano.');
    },
    [floorState, commitState, showToast],
  );

  const handleApplyBenefit = useCallback(
    (tableId: string, benefit: AppliedBenefit): string | null => {
      if (!floorState) return 'Estado no disponible.';
      const res = applyBenefitToTable(floorState, tableId, benefit);
      if (!res.ok || !res.data) return res.error ?? 'No se pudo aplicar el descuento.';
      commitState(res.data);
      showToast(`Aplicado: ${benefit.label}.`);
      return null;
    },
    [floorState, commitState, showToast],
  );

  const handleRemoveBenefit = useCallback(
    (tableId: string) => {
      if (!floorState) return;
      commitState(removeBenefitFromTable(floorState, tableId));
      showToast('Descuento o promoción eliminada.');
    },
    [floorState, commitState, showToast],
  );

  const handleJumpToCrossZoneTable = useCallback((table: DiningTable) => {
    setActiveArea(table.areaId);
    setStatusFilter('todos');
    setSearchQuery('');
    setSelectedTableId(table.id);
    setIsDrawerOpen(true);
  }, []);

  const handleOpenTable = useCallback(
    (tableId: string, guests: number, waiterName: string): string | null => {
      if (!floorState) return 'Estado no disponible.';
      const res = openTable(floorState, tableId, guests, waiterName);
      if (!res.ok || !res.data) return res.error ?? 'No se pudo abrir la mesa.';
      commitState(res.data);
      const t = res.data.tables.find((item) => item.id === tableId);
      showToast(`Mesa ${t?.number ?? ''} abierta para ${guests} personas.`);
      return null;
    },
    [floorState, commitState, showToast],
  );

  const handleUpdateGuests = useCallback(
    (tableId: string, guests: number): string | null => {
      if (!floorState) return null;
      const res = updateTableGuests(floorState, tableId, guests);
      if (!res.ok || !res.data) return res.error ?? 'Valor inválido.';
      commitState(res.data);
      return null;
    },
    [floorState, commitState],
  );

  const handleAddProduct = useCallback(
    (tableId: string, product: ProductCatalogItem, note = '') => {
      if (!floorState) return;
      const next = addProductToTable(floorState, tableId, product, note);
      commitState(next);
      showToast(`Se agregó ${product.name} (${formatMxn(product.priceCents)}).`);
    },
    [floorState, commitState, showToast],
  );

  const handleChangeItemQty = useCallback(
    (tableId: string, itemId: string, delta: number) => {
      if (!floorState) return;
      commitState(changeOrderItemQuantity(floorState, tableId, itemId, delta));
    },
    [floorState, commitState],
  );

  const handleRemoveItem = useCallback(
    (tableId: string, itemId: string) => {
      if (!floorState) return;
      commitState(removeOrderItem(floorState, tableId, itemId));
    },
    [floorState, commitState],
  );

  const handleUpdateItemNote = useCallback(
    (tableId: string, itemId: string, note: string) => {
      if (!floorState) return;
      commitState(updateOrderItemNote(floorState, tableId, itemId, note));
      showToast('Nota actualizada.');
    },
    [floorState, commitState, showToast],
  );

  const handleRequestCheck = useCallback(
    (tableId: string): string | null => {
      if (!floorState) return null;
      const res = requestCheck(floorState, tableId);
      if (!res.ok || !res.data) return res.error ?? 'No se pudo solicitar la cuenta.';
      commitState(res.data);
      const t = res.data.tables.find((item) => item.id === tableId);
      showToast(`Cuenta solicitada para Mesa ${t?.number ?? ''} (Demo).`);
      return null;
    },
    [floorState, commitState, showToast],
  );

  const handleReopenToOccupied = useCallback(
    (tableId: string) => {
      if (!floorState) return;
      commitState(reopenTableToOccupied(floorState, tableId));
      showToast('Mesa devuelta a estado Ocupada.');
    },
    [floorState, commitState, showToast],
  );

  const handleReleaseTable = useCallback(
    (tableId: string) => {
      if (!floorState) return;
      commitState(releaseTableToFree(floorState, tableId));
      showToast('Reserva liberada. La mesa quedó libre.');
    },
    [floorState, commitState, showToast],
  );

  const handleConfirmReset = useCallback(() => {
    const fresh = dataSource.reset();
    setFloorState(fresh);
    setShowResetModal(false);
    setActiveArea('salon');
    setSearchQuery('');
    setStatusFilter('todos');
    setSelectedEmptyCell(null);
    setDraftPreview(null);
    setIsEditMode(false);
    showToast('Demostración restablecida al estado inicial.');
  }, [dataSource, showToast]);

  // Skeleton de carga inicial
  if (!floorState || !allCounts || !areaCounts) {
    return (
      <div className="flex min-h-screen flex-col bg-[#F6F7F9]">
        <div className="h-16 bg-[#103D40]" />
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="w-full max-w-md rounded-xl border border-[#DFE5E8] bg-white p-6 text-center shadow-xs">
            <div className="mx-auto h-10 w-10 animate-pulse rounded-xl bg-[#103D40]/15" />
            <p className="mt-3 text-sm font-semibold text-[#162A32]">
              Cargando salón de Brisa del Puerto...
            </p>
          </div>
        </div>
      </div>
    );
  }

  const visibleTableIdSet = new Set(visibleTables.map((t) => t.id));
  const nextSuggestedNumber = getNextAvailableTableNumber(floorState.tables);

  const renderDetailOrAttention = (isMobileSheet = false) => {
    if (selectedEmptyCell) {
      return (
        <TableConfigPanel
          mode="create"
          areas={floorState.areas}
          initialNumber={nextSuggestedNumber}
          initialAreaId={selectedEmptyCell.areaId}
          initialShape="square"
          initialSize="mediana"
          gridPosition={{
            gridRow: selectedEmptyCell.gridRow,
            gridCol: selectedEmptyCell.gridCol,
          }}
          isMobileSheet={isMobileSheet}
          onDraftChange={setDraftPreview}
          onCancel={() => {
            setSelectedEmptyCell(null);
            setDraftPreview(null);
            setIsDrawerOpen(false);
          }}
          onSave={handleCreateTable}
        />
      );
    }

    if (selectedTable && isEditMode) {
      return (
        <TableConfigPanel
          mode="edit"
          areas={floorState.areas}
          initialNumber={selectedTable.number}
          initialAreaId={selectedTable.areaId}
          initialShape={selectedTable.shape}
          initialSize={selectedTable.size}
          editingTable={selectedTable}
          gridPosition={{
            gridRow: selectedTable.gridRow,
            gridCol: selectedTable.gridCol,
          }}
          isMobileSheet={isMobileSheet}
          onCancel={() => {
            setMovingTableId(null);
            setIsDrawerOpen(false);
            if (!isMobileSheet) {
              setSelectedTableId(null);
            }
          }}
          onSave={handleUpdateTableConfig}
          onStartMove={(id) => setMovingTableId((prev) => (prev === id ? null : id))}
          isMoving={movingTableId === selectedTable.id}
          onDelete={handleDeleteTable}
        />
      );
    }

    if (selectedTable) {
      return (
        <TableDetailPanel
          table={selectedTable}
          areaName={areaNameMap.get(selectedTable.areaId) ?? selectedTable.areaId}
          catalog={floorState.catalog}
          waiters={floorState.waiters}
          coupons={floorState.coupons}
          promotions={floorState.promotions}
          isMobileSheet={isMobileSheet}
          canApplyManualDiscount={
            !authSession || sessionHasAction(authSession, 'descuentos.aplicar')
          }
          onClose={() => {
            setIsDrawerOpen(false);
            if (!isMobileSheet) {
              setSelectedTableId(null);
            }
          }}
          onOpenTable={handleOpenTable}
          onUpdateGuests={handleUpdateGuests}
          onAddProduct={handleAddProduct}
          onChangeItemQty={handleChangeItemQty}
          onRemoveItem={handleRemoveItem}
          onUpdateItemNote={handleUpdateItemNote}
          onApplyBenefit={handleApplyBenefit}
          onRemoveBenefit={handleRemoveBenefit}
          onRequestCheck={handleRequestCheck}
          onReopenToOccupied={handleReopenToOccupied}
          onReleaseTable={handleReleaseTable}
        />
      );
    }

    return (
      <AttentionPanel
        tables={floorState.tables}
        areas={floorState.areas}
        onSelectTable={handleSelectTable}
      />
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F7F9] text-[#162A32]">
      {/* ENCABEZADO 64 px */}
      <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[#0B2D30] bg-[#103D40] px-3 text-white sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#BD400D] text-white shadow-xs">
            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-base font-bold tracking-tight">
                Restia
              </span>
              {isAuthenticated ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#E8F7F0] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#0B6640]">
                  <Cloud className="h-3 w-3" aria-hidden="true" />
                  Persistente
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center rounded-md bg-[#FFF5E0] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#8C4300]">
                  Demostración
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 truncate text-xs text-white/80">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {isAuthenticated && authSession && authSession.allowedBranches.length > 1 && onSwitchBranch ? (
                <label className="flex items-center gap-1">
                  <span className="sr-only">Seleccionar sucursal</span>
                  <span className="hidden font-semibold text-white sm:inline">
                    {authSession.organization.name} ·
                  </span>
                  <select
                    aria-label="Selector de sucursal"
                    value={activeBranchId ?? floorState.branch.id}
                    onChange={(e) => onSwitchBranch(e.target.value)}
                    className="rounded-md bg-white/15 px-2 py-0.5 text-xs font-semibold text-white outline-none hover:bg-white/25"
                  >
                    {authSession.allowedBranches.map((b) => (
                      <option key={b.id} value={b.id} className="text-[#162A32]">
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="truncate">
                  {floorState.branch.organizationName} · {floorState.branch.branchName}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Estado operativo del encabezado */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden items-center gap-2 rounded-xl bg-white/10 px-3 py-1.5 text-xs xl:flex">
            <span className="font-medium text-white/80">Turno:</span>
            <span className="font-semibold text-white">
              {floorState.branch.shiftLabel}
            </span>
          </div>

          <div
            className="hidden items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs md:flex"
            title={
              isAuthenticated
                ? 'Conectado a la API persistente /api/v1 con aislamiento por empresa'
                : 'Los datos se guardan únicamente en este navegador en modo demostración'
            }
          >
            {isAuthenticated ? (
              <>
                <Cloud className="h-3.5 w-3.5 text-[#9AD8BC]" aria-hidden="true" />
                <span className="font-medium text-white">API /api/v1</span>
              </>
            ) : (
              <>
                <HardDrive className="h-3.5 w-3.5 text-[#9AD8BC]" aria-hidden="true" />
                <span className="font-medium text-white">Datos locales</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowGuideModal(true)}
            aria-label="Abrir guía rápida y ayuda"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
          >
            <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Ayuda</span>
          </button>

          <div className="hidden items-center gap-2 rounded-xl bg-white/10 px-3 py-1.5 text-xs sm:flex">
            <User className="h-4 w-4 shrink-0 text-white/90" aria-hidden="true" />
            <div className="leading-tight">
              <div className="font-semibold text-white">
                {authSession ? authSession.user.fullName : 'Carlos Vega'}
              </div>
              <div className="text-[11px] text-white/75">
                {authSession ? ROLE_LABELS[authSession.role] : 'Mesero'}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Advertencia compacta única de caja sin abrir (no bloqueante) */}
      {!floorState.branch.cashRegisterOpen && !dismissedCashNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5C065] bg-[#FFFBF2] px-3 py-2 text-xs text-[#8C4300] sm:px-4"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {isAuthenticated ? (
                <>
                  <strong>Caja sin abrir:</strong> Puedes operar mesas y pedidos; abre tu turno en{' '}
                  <Link href="/operacion/caja" className="font-bold underline">
                    Caja y ventas
                  </Link>{' '}
                  para registrar cobros.
                </>
              ) : (
                <>
                  <strong>Caja sin abrir (Demo):</strong> Puedes operar mesas y pedidos en borrador.
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isAuthenticated && canManageAdmin && !authSession?.onboardingCompleted ? (
              <Link
                href="/configuracion/alta-guiada"
                className="rounded-lg bg-[#8C4300]/10 px-2.5 py-1 font-semibold text-[#8C4300] hover:bg-[#8C4300]/20"
              >
                Retomar alta guiada
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setShowGuideModal(true)}
                className="rounded-lg bg-[#8C4300]/10 px-2.5 py-1 font-semibold text-[#8C4300] hover:bg-[#8C4300]/20"
              >
                Retomar guía
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedCashNotice(true)}
              aria-label="Ocultar aviso de caja"
              className="rounded-lg p-1 text-[#8C4300] hover:bg-[#8C4300]/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* CUERPO PRINCIPAL */}
      <div className="flex min-h-0 flex-1">
        {/* BARRA LATERAL (224px con ícono y nombre siempre visible por defecto; plegable a 72px; oculta en celular) */}
        <aside
          aria-label="Navegación principal"
          className={`sticky top-16 hidden max-h-[calc(100vh-64px)] shrink-0 flex-col justify-between border-r border-[#DFE5E8] bg-white transition-all md:flex ${
            sidebarCollapsed ? 'w-[72px]' : 'w-[224px]'
          }`}
        >
          <div className="flex-1 space-y-4 overflow-y-auto p-2.5">
            <div>
              {!sidebarCollapsed && (
                <div className="px-2.5 pb-2 pt-1 text-[11px] font-bold uppercase tracking-wider text-[#48606A]">
                  Operación
                </div>
              )}
              <nav aria-label="Módulos activos" className="space-y-1">
                <button
                  type="button"
                  aria-current="page"
                  onClick={() => {
                    setIsMobileAttentionOpen(false);
                  }}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl bg-[#103D40] px-3 py-2.5 text-sm font-semibold text-white ${
                    sidebarCollapsed ? 'justify-center px-0' : ''
                  }`}
                  title="Mesas"
                >
                  <UtensilsCrossed className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span>Mesas</span>}
                </button>
                {isAuthenticated && (
                  <>
                    {canView('pedidos') && (
                      <Link
                        href="/operacion/pedidos"
                        title="Pedidos y comandas (Mostrador, Express, Domicilio)"
                        className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                          sidebarCollapsed ? 'justify-center px-0' : ''
                        }`}
                      >
                        <ReceiptText
                          className="h-5 w-5 shrink-0 text-[#48606A]"
                          aria-hidden="true"
                        />
                        {!sidebarCollapsed && <span>Pedidos y comandas</span>}
                      </Link>
                    )}
                    {canView('cocina') && (
                      <Link
                        href="/operacion/cocina"
                        title="Monitor de cocina KDS"
                        className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                          sidebarCollapsed ? 'justify-center px-0' : ''
                        }`}
                      >
                        <ChefHat
                          className="h-5 w-5 shrink-0 text-[#48606A]"
                          aria-hidden="true"
                        />
                        {!sidebarCollapsed && <span>Cocina KDS</span>}
                      </Link>
                    )}
                    {canView('caja') && (
                      <Link
                        href="/operacion/caja"
                        title="Caja y control de ventas"
                        className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                          sidebarCollapsed ? 'justify-center px-0' : ''
                        }`}
                      >
                        <Wallet
                          className="h-5 w-5 shrink-0 text-[#48606A]"
                          aria-hidden="true"
                        />
                        {!sidebarCollapsed && <span>Caja y ventas</span>}
                      </Link>
                    )}
                    {canView('clientes') && (
                      <>
                        <Link
                          href="/operacion/clientes"
                          title="Clientes, fidelización y reservas"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <Users
                            className="h-5 w-5 shrink-0 text-[#48606A]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>Clientes y reservas</span>}
                        </Link>
                        <Link
                          href="/operacion/escanear-qr"
                          title="Escáner QR de clientes (app instalable)"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <QrCode
                            className="h-5 w-5 shrink-0 text-[#BD400D]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>Escáner QR Club</span>}
                        </Link>
                        <Link
                          href="/operacion/qr-mesas"
                          title="Imprimir códigos QR fijos por mesa"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <QrCode
                            className="h-5 w-5 shrink-0 text-[#103D40]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>QRs fijos de mesas</span>}
                        </Link>
                        <Link
                          href="/mesero"
                          title="Restia Meseros (interfaz táctil por mesa)"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <Users
                            className="h-5 w-5 shrink-0 text-[#BD400D]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>Restia Meseros</span>}
                        </Link>
                        <Link
                          href="/cocina-kds"
                          title="Restia Kitchen (monitor negro cocina)"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <ChefHat
                            className="h-5 w-5 shrink-0 text-[#162A32]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>Monitor Cocina (Negro)</span>}
                        </Link>
                        <Link
                          href="/barra-kds"
                          title="Restia Bar (monitor negro barra)"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <ChefHat
                            className="h-5 w-5 shrink-0 text-[#BD400D]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>Monitor Barra (Negro)</span>}
                        </Link>
                        <Link
                          href="/operacion/limpieza"
                          title="Roles de limpieza y rotación automática"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <ShieldCheck
                            className="h-5 w-5 shrink-0 text-[#0B6640]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>Limpieza y rotación</span>}
                        </Link>
                        <Link
                          href="/operacion/recepcion"
                          title="Recepción, despacho, PIN y liquidación de repartidores"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <Truck
                            className="h-5 w-5 shrink-0 text-[#103D40]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>Recepción y despacho</span>}
                        </Link>
                        <Link
                          href="/administracion/restia-v4"
                          title="Resumen Ejecutivo IA, Cadena Central y Wallets (V4)"
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                            sidebarCollapsed ? 'justify-center px-0' : ''
                          }`}
                        >
                          <ShieldCheck
                            className="h-5 w-5 shrink-0 text-[#BD400D]"
                            aria-hidden="true"
                          />
                          {!sidebarCollapsed && <span>Centro RESTIA 4.0</span>}
                        </Link>
                      </>
                    )}
                    {canView('tienda') && (
                      <Link
                        href="/operacion/reparto"
                        title="Tienda en línea, carta QR y reparto"
                        className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                          sidebarCollapsed ? 'justify-center px-0' : ''
                        }`}
                      >
                        <QrCode
                          className="h-5 w-5 shrink-0 text-[#48606A]"
                          aria-hidden="true"
                        />
                        {!sidebarCollapsed && <span>Tienda, QR y reparto</span>}
                      </Link>
                    )}
                    {canView('whatsapp') && (
                      <Link
                        href="/operacion/whatsapp-ia"
                        title="WhatsApp y agentes de IA"
                        className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                          sidebarCollapsed ? 'justify-center px-0' : ''
                        }`}
                      >
                        <MessageSquare
                          className="h-5 w-5 shrink-0 text-[#48606A]"
                          aria-hidden="true"
                        />
                        {!sidebarCollapsed && <span>WhatsApp e IA</span>}
                      </Link>
                    )}
                  </>
                )}
              </nav>
            </div>

            {isAuthenticated && hasAnyAdminView && (
              <div>
                {!sidebarCollapsed && (
                  <div className="px-2.5 pb-2 pt-1 text-[11px] font-bold uppercase tracking-wider text-[#48606A]">
                    Administración
                  </div>
                )}
                <nav aria-label="Administración habilitada" className="space-y-1">
                  {canView('productos') && (
                    <Link
                      href="/administracion/productos"
                      title="Productos y catálogo"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <Package
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Productos</span>}
                    </Link>
                  )}
                  {canView('inventario') && (
                    <Link
                      href="/administracion/inventario"
                      title="Recetas, proveedores e inventario"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <Boxes
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Inventario y recetas</span>}
                    </Link>
                  )}
                  {canView('inventario') && (
                    <Link
                      href="/administracion/costeo"
                      title="Costeo avanzado, gastos fijos y variables"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <Calculator
                        className="h-5 w-5 shrink-0 text-[#BD400D]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Costeo avanzado</span>}
                    </Link>
                  )}
                  <Link
                    href="/operacion/equipos"
                    title="Equipos y mantenimiento preventivo/correctivo"
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                      sidebarCollapsed ? 'justify-center px-0' : ''
                    }`}
                  >
                    <Wrench
                      className="h-5 w-5 shrink-0 text-[#48606A]"
                      aria-hidden="true"
                    />
                    {!sidebarCollapsed && <span>Equipos</span>}
                  </Link>
                  {canView('finanzas') && (
                    <Link
                      href="/administracion/finanzas"
                      title="Gastos, finanzas y reportes"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <BarChart3
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Finanzas y reportes</span>}
                    </Link>
                  )}
                  {canView('finanzas') && (
                    <Link
                      href="/administracion/contabilidad"
                      title="Contabilidad, catálogo SAT y apertura CSV"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <BookOpen
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Contabilidad</span>}
                    </Link>
                  )}
                  <Link
                    href="/administracion/modulos-v2"
                    title="Suite Operativa V2 (Fases 23–32)"
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                      sidebarCollapsed ? 'justify-center px-0' : ''
                    }`}
                  >
                    <BookOpen className="h-5 w-5 shrink-0 text-[#48606A]" aria-hidden="true" />
                    {!sidebarCollapsed && <span>Módulos V2</span>}
                  </Link>
                  {canView('pagos_cfdi') && (
                    <Link
                      href="/administracion/pagos-cfdi"
                      title="Pagos Mercado Pago y CFDI 4.0"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <ReceiptText
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Pagos y CFDI</span>}
                    </Link>
                  )}
                  {canView('rh') && isHrModuleEnabled && (
                    <Link
                      href="/rh"
                      title="Recursos Humanos · Expedientes y Patrones"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <Users
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Recursos Humanos</span>}
                    </Link>
                  )}
                </nav>
              </div>
            )}

            {isAuthenticated && canView('configuracion') && (
              <>
                <div>
                  {!sidebarCollapsed && (
                    <div className="px-2.5 pb-2 pt-1 text-[11px] font-bold uppercase tracking-wider text-[#48606A]">
                      Configuración
                    </div>
                  )}
                  <nav aria-label="Configuración habilitada" className="space-y-1">
                    <Link
                      href="/configuracion/operacion"
                      title="Nombre del restaurante, cajas, turnos y cocina"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <Settings2
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Restaurante y cajas</span>}
                    </Link>
                    <Link
                      href="/administracion/suscripcion"
                      title="Suscripción, plan y consumo"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <ShieldCheck
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Suscripción y plan</span>}
                    </Link>
                    <Link
                      href="/configuracion/equipo"
                      title="Equipo y accesos"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <ShieldCheck
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Equipo y accesos</span>}
                    </Link>
                    {canView('impresion') && (
                      <Link
                        href="/operacion/impresion"
                        title="Impresión ESC/POS y contingencia offline"
                        className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                          sidebarCollapsed ? 'justify-center px-0' : ''
                        }`}
                      >
                        <Printer
                          className="h-5 w-5 shrink-0 text-[#48606A]"
                          aria-hidden="true"
                        />
                        {!sidebarCollapsed && <span>Impresión y contingencia</span>}
                      </Link>
                    )}
                    <Link
                      href="/configuracion/alta-guiada"
                      title="Alta guiada"
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      }`}
                    >
                      <ClipboardCheck
                        className="h-5 w-5 shrink-0 text-[#48606A]"
                        aria-hidden="true"
                      />
                      {!sidebarCollapsed && <span>Alta guiada</span>}
                    </Link>
                  </nav>
                </div>
              </>
            )}
          </div>

          <div className="space-y-1.5 border-t border-[#DFE5E8] p-2.5">
            {isAuthenticated ? (
              <>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title="Cerrar sesión"
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#BD400D] hover:bg-[#FFF5F0] ${
                      sidebarCollapsed ? 'justify-center px-0' : ''
                    }`}
                  >
                    <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed && <span>Cerrar sesión</span>}
                  </button>
                )}
              </>
            ) : (
              <>
                <Link
                  href="/acceso"
                  title="Iniciar sesión empresarial"
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#103D40] hover:bg-[#F0F7F7] ${
                    sidebarCollapsed ? 'justify-center px-0' : ''
                  }`}
                >
                  <Building2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span>Acceso empresa</span>}
                </Link>
                <button
                  type="button"
                  onClick={() => setShowGuideModal(true)}
                  title="Guía rápida"
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#162A32] hover:bg-[#F6F7F9] ${
                    sidebarCollapsed ? 'justify-center px-0' : ''
                  }`}
                >
                  <HelpCircle
                    className="h-5 w-5 shrink-0 text-[#48606A]"
                    aria-hidden="true"
                  />
                  {!sidebarCollapsed && <span>Guía rápida</span>}
                </button>
                <button
                  type="button"
                  onClick={() => setShowResetModal(true)}
                  title="Restablecer demo"
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-[#BD400D] hover:bg-[#FFF5F0] ${
                    sidebarCollapsed ? 'justify-center px-0' : ''
                  }`}
                >
                  <RotateCcw className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span>Restablecer demo</span>}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Plegar barra lateral'}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl border border-[#DFE5E8] px-3 py-2 text-xs font-semibold text-[#48606A] hover:bg-[#F6F7F9] ${
                sidebarCollapsed ? 'justify-center px-0' : ''
              }`}
            >
              {sidebarCollapsed ? (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              ) : (
                <>
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Plegar menú</span>
                </>
              )}
            </button>
          </div>
        </aside>

        {/* CENTRO FLEXIBLE */}
        <main
          id="contenido-principal"
          className="flex min-w-0 flex-1 flex-col pb-20 md:pb-6"
        >
          {/* Barra de canal y resumen global */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE5E8] bg-white px-3 py-2.5 sm:px-5">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-[#162A32] sm:text-lg">
                Operación · Mesas
              </h1>
              <span className="rounded-lg bg-[#E8F7F0] px-2.5 py-1 text-xs font-bold text-[#0B6640] tabular-nums">
                {allCounts.libre} libres en el local
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* Botón rápido de atención en tablet (xl ya muestra panel derecho) */}
              <button
                type="button"
                onClick={() => {
                  setSelectedTableId(null);
                  setIsDrawerOpen(true);
                }}
                className="hidden min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-white px-3 py-2 text-xs font-semibold text-[#162A32] hover:bg-[#F6F7F9] md:inline-flex xl:hidden"
              >
                <BellRing className="h-4 w-4 text-[#BD400D]" aria-hidden="true" />
                <span>Atención ({attentionCount})</span>
              </button>

              <button
                type="button"
                onClick={() => setShowResetModal(true)}
                className="hidden min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-white px-3 py-2 text-xs font-semibold text-[#48606A] hover:bg-[#F6F7F9] sm:inline-flex md:hidden"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Restablecer</span>
              </button>
            </div>
          </div>

          {/* Controles: Zonas, Buscador y Alternador Plano/Lista */}
          <div className="space-y-3 border-b border-[#DFE5E8] bg-[#F6F7F9] px-3 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Selector dinámico de salas + botón Nueva sala */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Zonas del restaurante"
                  className="flex flex-wrap gap-1 rounded-xl border border-[#DFE5E8] bg-white p-1"
                >
                  {floorState.areas.map((area) => {
                    const count = floorState.tables.filter(
                      (t) => t.areaId === area.id,
                    ).length;
                    return (
                      <button
                        key={area.id}
                        type="button"
                        role="tab"
                        aria-selected={activeArea === area.id}
                        onClick={() => setActiveArea(area.id)}
                        className={`min-h-[44px] whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors tabular-nums ${
                          activeArea === area.id
                            ? 'bg-[#103D40] text-white'
                            : 'text-[#162A32] hover:bg-[#F6F7F9]'
                        }`}
                      >
                        {area.name} ({count})
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeArea === 'todas'}
                    onClick={() => setActiveArea('todas')}
                    className={`min-h-[44px] whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors tabular-nums ${
                      activeArea === 'todas'
                        ? 'bg-[#103D40] text-white'
                        : 'text-[#162A32] hover:bg-[#F6F7F9]'
                    }`}
                  >
                    Todo ({allCounts.total})
                  </button>
                </div>

                {(!isAuthenticated || canManageAdmin) && (
                  <button
                    type="button"
                    onClick={() => setShowNewAreaModal(true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#103D40]/30 bg-white px-3 py-2 text-xs font-bold text-[#103D40] hover:bg-[#F0F7F7]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Nueva sala</span>
                  </button>
                )}
              </div>

              {/* Buscador + Vista Plano/Lista */}
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <div className="relative w-full sm:w-44">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar mesa..."
                    aria-label="Buscar mesa por número o responsable"
                    className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-white pl-9 pr-9 text-sm text-[#162A32] placeholder:text-[#48606A]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Limpiar búsqueda"
                      className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#48606A] hover:bg-[#F6F7F9]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Alternador Plano / Lista */}
                <div
                  role="group"
                  aria-label="Tipo de vista"
                  className="inline-flex rounded-xl border border-[#DFE5E8] bg-white p-1"
                >
                  <button
                    type="button"
                    aria-pressed={viewMode === 'plano'}
                    onClick={() => setViewMode('plano')}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      viewMode === 'plano'
                        ? 'bg-[#103D40] text-white'
                        : 'text-[#162A32] hover:bg-[#F6F7F9]'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                    <span>Plano</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={viewMode === 'lista'}
                    onClick={() => setViewMode('lista')}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      viewMode === 'lista'
                        ? 'bg-[#103D40] text-white'
                        : 'text-[#162A32] hover:bg-[#F6F7F9]'
                    }`}
                  >
                    <List className="h-4 w-4" aria-hidden="true" />
                    <span>Lista</span>
                  </button>
                </div>
                {/* Botón Editar plano / Salir de edición (solo con permiso en modo autenticado) */}
                {(!isAuthenticated || canManageAdmin) && (
                  <button
                    type="button"
                    aria-pressed={isEditMode}
                    onClick={() => {
                      const nextEdit = !isEditMode;
                      setIsEditMode(nextEdit);
                      setMovingTableId(null);
                      if (nextEdit) {
                        setViewMode('plano');
                      } else {
                        setSelectedEmptyCell(null);
                        setDraftPreview(null);
                      }
                    }}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      isEditMode
                        ? 'border-[#BD400D] bg-[#BD400D] text-white hover:bg-[#9F350A]'
                        : 'border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9]'
                    }`}
                  >
                    {isEditMode ? (
                      <>
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>Salir de edición</span>
                      </>
                    ) : (
                      <>
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        <span>Editar plano</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Filtros por estado con recuentos calculados */}
            <div
              role="group"
              aria-label="Filtrar mesas por estado"
              className="flex flex-wrap items-center gap-2"
            >
              {(
                [
                  { id: 'todos', label: 'Todas', count: areaCounts.total },
                  { id: 'libre', label: 'Libres', count: areaCounts.libre },
                  { id: 'ocupada', label: 'Ocupadas', count: areaCounts.ocupada },
                  { id: 'reservada', label: 'Reservadas', count: areaCounts.reservada },
                  {
                    id: 'cuenta_solicitada',
                    label: 'Cuenta solicitada',
                    count: areaCounts.cuenta_solicitada,
                  },
                ] as const
              ).map((chip) => {
                const active = statusFilter === chip.id;
                const statusMeta =
                  chip.id === 'todos' ? null : TABLE_STATUS_META[chip.id];
                const ChipIcon = statusMeta?.icon;

                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(chip.id)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors tabular-nums ${
                      active
                        ? 'border-[#103D40] bg-[#103D40] text-white'
                        : 'border-[#DFE5E8] bg-white text-[#162A32] hover:border-[#103D40]/50'
                    }`}
                  >
                    {ChipIcon && (
                      <ChipIcon
                        className={`h-3.5 w-3.5 ${active ? 'text-white' : statusMeta.badgeText}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{chip.label}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#F0F3F5] text-[#162A32]'
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Área de mesas */}
          <div className="flex-1 p-2.5 sm:p-4">
            {/* Sugerencia de salto entre zonas (ej. buscar Mesa 10 desde Salón) */}
            {crossZoneMatches.length > 0 && (
              <div className="mb-4 rounded-xl border border-[#9EC2FA] bg-[#EAF2FF] p-3.5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#134B9A]">
                  Encontrada en otra zona
                </p>
                <div className="mt-2 space-y-2">
                  {crossZoneMatches.map((table) => {
                    const targetAreaName =
                      areaNameMap.get(table.areaId) ?? table.areaId;
                    const meta = TABLE_STATUS_META[table.status];
                    const total = calculateOrderTotalCents(table);

                    return (
                      <div
                        key={table.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 shadow-2xs"
                      >
                        <div className="text-sm text-[#162A32]">
                          <strong>Mesa {table.number}</strong> está en{' '}
                          <strong>{targetAreaName}</strong> ({meta.label}
                          {table.guests > 0 ? ` · ${table.guests} pers.` : ''}
                          {total > 0 ? ` · ${formatMxn(total)}` : ''})
                        </div>
                        <button
                          type="button"
                          onClick={() => handleJumpToCrossZoneTable(table)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
                        >
                          <span>
                            Ir a {targetAreaName} y abrir Mesa {table.number}
                          </span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Estado vacío cuando no hay coincidencias (solo si hay filtro/búsqueda activa o en vista lista) */}
            {visibleTables.length === 0 &&
            (viewMode === 'lista' || Boolean(normalizedQuery) || statusFilter !== 'todos') ? (
              <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-white p-8 text-center">
                <p className="text-base font-bold text-[#162A32]">
                  No hay mesas visibles con los filtros actuales
                </p>
                <p className="mt-1 text-sm text-[#48606A]">
                  {crossZoneMatches.length > 0
                    ? 'Usa el botón de arriba para ir directo a la otra zona.'
                    : 'Limpia el buscador o selecciona «Todas» para volver a ver las mesas.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('todos');
                  }}
                  className="mt-4 min-h-[44px] rounded-xl bg-[#103D40] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0B2D30]"
                >
                  Mostrar todas las mesas
                </button>
              </div>
            ) : viewMode === 'plano' ? (
              <div className="space-y-5">
                {(activeArea === 'todas'
                  ? floorState.areas
                  : floorState.areas.filter((a) => a.id === activeArea)
                ).map((area) => {
                  const allAreaTables = floorState.tables.filter(
                    (t) => t.areaId === area.id,
                  );

                  return (
                    <FloorGridCanvas
                      key={area.id}
                      area={area}
                      allAreaTables={allAreaTables}
                      visibleTableIds={visibleTableIdSet}
                      selectedTableId={selectedTableId}
                      selectedEmptyCell={selectedEmptyCell}
                      draftPreview={draftPreview}
                      isEditMode={isEditMode}
                      movingTableId={movingTableId}
                      canDeleteArea={area.id !== 'salon' && area.id !== 'terraza'}
                      onSelectTable={handleSelectTable}
                      onSelectEmptyCell={handleSelectEmptyCell}
                      onMoveTableByKey={handleMoveTableByKey}
                      onDeleteArea={handleDeleteArea}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2.5" aria-label="Lista de mesas">
                {visibleTables.map((table) => (
                  <TableCard
                    key={table.id}
                    table={table}
                    areaName={areaNameMap.get(table.areaId) ?? table.areaId}
                    selected={selectedTableId === table.id}
                    viewMode="lista"
                    showAreaBadge={activeArea === 'todas'}
                    onSelect={handleSelectTable}
                  />
                ))}
              </div>
            )}
          </div>
        </main>

        {/* PANEL DERECHO EN ESCRITORIO (>= 1280px): amplio para pedidos */}
        <aside
          aria-label="Detalle de mesa y atención"
          className="hidden w-[460px] shrink-0 border-l border-[#DFE5E8] bg-white xl:block 2xl:w-[500px]"
        >
          <div
            className={`sticky top-16 ${
              !floorState.branch.cashRegisterOpen && !dismissedCashNotice
                ? 'h-[calc(100vh-6.5rem)]'
                : 'h-[calc(100vh-4rem)]'
            }`}
          >
            {renderDetailOrAttention(false)}
          </div>
        </aside>
      </div>

      {/* PANEL SUPERPUESTO EN TABLET (768px - 1279px): conserva selección y scroll */}
      {isDrawerOpen && (
        <div
          className="fixed inset-0 z-40 hidden bg-[#162A32]/40 backdrop-blur-[1px] md:flex md:justify-end xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Detalle de mesa"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsDrawerOpen(false);
          }}
        >
          <div className="h-full w-[440px] max-w-[92vw] bg-white shadow-2xl">
            {renderDetailOrAttention(false)}
          </div>
        </div>
      )}

      {/* DETALLE / CONFIGURACIÓN A PANTALLA COMPLETA EN CELULAR (< 768px) */}
      {isDrawerOpen && (selectedTable || selectedEmptyCell) && (
        <div
          className="fixed inset-0 z-40 bg-white md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={
            selectedEmptyCell
              ? 'Crear nueva mesa'
              : `Detalle Mesa ${selectedTable?.number ?? ''}`
          }
        >
          {renderDetailOrAttention(true)}
        </div>
      )}

      {/* PANEL DE ATENCIÓN EN CELULAR (< 768px) */}
      {isMobileAttentionOpen && (
        <div
          className="fixed inset-0 z-40 flex flex-col bg-white md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mesas que requieren atención"
        >
          <div className="flex items-center justify-between border-b border-[#DFE5E8] px-4 py-3">
            <span className="text-base font-bold text-[#162A32]">
              Atención prioritaria
            </span>
            <button
              type="button"
              onClick={() => setIsMobileAttentionOpen(false)}
              aria-label="Cerrar panel de atención"
              className="flex h-11 w-11 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <AttentionPanel
              tables={floorState.tables}
              areas={floorState.areas}
              onSelectTable={handleSelectTable}
            />
          </div>
        </div>
      )}

      {/* NAVEGACIÓN INFERIOR EN CELULAR (< 768px) */}
      <nav
        aria-label="Navegación móvil"
        className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-[#DFE5E8] bg-white md:hidden"
      >
        <button
          type="button"
          onClick={() => {
            setIsDrawerOpen(false);
            setIsMobileAttentionOpen(false);
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            !isMobileAttentionOpen ? 'text-[#103D40]' : 'text-[#48606A]'
          }`}
        >
          <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
          <span>Mesas</span>
        </button>

        <button
          type="button"
          onClick={() => setIsMobileAttentionOpen(true)}
          className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            isMobileAttentionOpen ? 'text-[#103D40]' : 'text-[#48606A]'
          }`}
        >
          <BellRing className="h-5 w-5" aria-hidden="true" />
          <span>Atención ({attentionCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[#48606A]"
        >
          <HelpCircle className="h-5 w-5" aria-hidden="true" />
          <span>Guía</span>
        </button>

        <button
          type="button"
          onClick={() => setShowResetModal(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[#BD400D]"
        >
          <RotateCcw className="h-5 w-5" aria-hidden="true" />
          <span>Restablecer</span>
        </button>
      </nav>

      {/* TOAST DE CONFIRMACIÓN */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#162A32] px-4 py-2.5 text-sm font-medium text-white shadow-lg md:bottom-6"
        >
          {toastMessage}
        </div>
      )}

      {/* MODALES */}
      <ResetConfirmModal
        open={showResetModal}
        onCancel={() => setShowResetModal(false)}
        onConfirm={handleConfirmReset}
      />
      <NewAreaModal
        open={showNewAreaModal}
        onCancel={() => setShowNewAreaModal(false)}
        onCreate={handleCreateArea}
      />
      <GuideModal open={showGuideModal} onClose={() => setShowGuideModal(false)} />
    </div>
  );
}
