'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  Boxes,
  Banknote,
  ChevronDown,
  MonitorPlay,
  Megaphone,
  Package,
  ReceiptText,
  Settings2,
  Sparkles,
  ShoppingBag,
  Truck,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { ALL_USER_VIEWS, type UserViewKey } from '@mesa-norte/contracts';

interface MenuItem {
  href: string;
  label: string;
  /** Basta con tener una de estas pantallas asignadas */
  views: UserViewKey[];
  /** Módulo del plan que debe estar activo */
  module?: string;
}

const MENU: { key: string; label: string; icon: LucideIcon; items: MenuItem[] }[] = [
  {
    key: 'operacion',
    label: 'Operación',
    icon: UtensilsCrossed,
    items: [
      { href: '/operacion/mesas', label: 'Mesas', views: ['mesas'] },
      { href: '/operacion/pedidos', label: 'Pedidos y comandas', views: ['pedidos'] },
      { href: '/operacion/pedidos?canal=reservas', label: 'Reservas', views: ['pedidos'] },
      { href: '/operacion/cocina', label: 'Cocina', views: ['cocina'] },
      { href: '/operacion/tareas', label: 'Tareas', views: [...ALL_USER_VIEWS] },
      { href: '/mesero', label: 'Tablet de meseros', views: ['pedidos'] },
    ],
  },
  {
    key: 'ventas',
    label: 'Ventas y cajas',
    icon: Banknote,
    items: [
      { href: '/operacion/caja', label: 'Cobrar', views: ['caja'] },
      { href: '/ventas', label: 'Historial de ventas', views: ['caja'] },
      { href: '/administracion/facturacion', label: 'Facturación', views: ['caja', 'pagos_cfdi'] },
      { href: '/ventas?ver=movimientos', label: 'Movimientos de caja', views: ['caja'] },
      { href: '/ventas?ver=arqueos', label: 'Arqueos de caja', views: ['caja'] },
      { href: '/operacion/recepcion?ver=corte', label: 'Corte de repartidores', views: ['caja'] },
      { href: '/ventas?ver=propinas', label: 'Propinas', views: ['caja'] },
      { href: '/ventas?ver=descuentos', label: 'Descuentos', views: ['caja'] },
    ],
  },
  {
    key: 'monitores',
    label: 'Monitores',
    icon: MonitorPlay,
    items: [
      { href: '/cocina-kds', label: 'Monitor de cocina', views: ['cocina'] },
      { href: '/barra-kds', label: 'Monitor de barra', views: ['cocina'] },
    ],
  },
  {
    key: 'clientes',
    label: 'Clientes y tienda',
    icon: ShoppingBag,
    items: [
      { href: '/operacion/clientes', label: 'Clientes', views: ['clientes'] },
      { href: '/operacion/escanear-qr', label: 'Escáner QR Club', views: ['clientes'] },
      { href: '/operacion/qr-mesas', label: 'QR de mesas', views: ['clientes', 'tienda'] },
      { href: '/operacion/reparto', label: 'Tienda y reparto', views: ['tienda'] },
      { href: '/administracion/diseno-tienda', label: 'Diseño de tu tienda', views: ['configuracion'] },
      { href: '/administracion/app-restia', label: 'App Restia y entregas', views: ['configuracion'] },
      { href: '/operacion/recepcion', label: 'Recepción y despacho', views: ['clientes', 'tienda'] },
      { href: '/operacion/whatsapp-ia', label: 'WhatsApp e IA', views: ['whatsapp'] },
    ],
  },
  {
    key: 'marketing',
    label: 'Marketing',
    icon: Megaphone,
    items: [
      { href: '/operacion/campanas', label: 'Campañas y ventas', views: ['marketing'] },
      { href: '/operacion/promociones-web', label: 'Páginas de promociones', views: ['marketing'] },
      { href: '/operacion/formularios', label: 'Formularios y encuestas', views: ['marketing'] },
      { href: '/operacion/correos', label: 'Correos masivos', views: ['marketing'] },
      { href: '/operacion/automatizaciones', label: 'Automatizaciones', views: ['marketing'] },
    ],
  },
  {
    key: 'productos',
    label: 'Productos',
    icon: Package,
    items: [
      { href: '/administracion/productos', label: 'Productos', views: ['productos'] },
      { href: '/administracion/productos?ver=combos', label: 'Combos y paquetes', views: ['productos'] },
      { href: '/administracion/productos?ver=fichas', label: 'Fichas técnicas', views: ['productos'] },
    ],
  },
  {
    key: 'inventario',
    label: 'Ingredientes, recetas e inventario',
    icon: Boxes,
    items: [
      { href: '/administracion/inventario', label: 'Ingredientes', views: ['inventario'] },
      { href: '/administracion/inventario?ver=recetas', label: 'Recetas', views: ['inventario'] },
      { href: '/administracion/inventario?ver=subrecetas', label: 'Subrecetas', views: ['inventario'] },
      { href: '/administracion/inventario?ver=stock', label: 'Control de stock', views: ['inventario'] },
      { href: '/administracion/inventario?ver=conteos', label: 'Conteo físico', views: ['inventario'] },
      { href: '/administracion/inventario?ver=mermas', label: 'Mermas', views: ['inventario'] },
      { href: '/administracion/inventario?ver=traspasos', label: 'Traspasos', views: ['inventario'] },
      { href: '/administracion/inventario?ver=movimientos', label: 'Control de inventario', views: ['inventario'] },
      { href: '/administracion/costeo', label: 'Costeo', views: ['inventario'] },
    ],
  },
  {
    key: 'proveedores',
    label: 'Proveedores',
    icon: Truck,
    items: [
      { href: '/proveedores', label: 'Listado', views: ['inventario', 'finanzas'] },
      {
        href: '/proveedores?ver=cuentas',
        label: 'Cuentas corrientes',
        views: ['inventario', 'finanzas'],
      },
      {
        href: '/proveedores?ver=compras',
        label: 'Compras y devoluciones',
        views: ['inventario', 'finanzas'],
      },
    ],
  },
  {
    key: 'gastos',
    label: 'Gastos',
    icon: ReceiptText,
    items: [
      { href: '/gastos', label: 'Historial de gastos', views: ['finanzas'] },
      { href: '/gastos?ver=compras', label: 'Compras y devoluciones', views: ['finanzas'] },
      { href: '/gastos?ver=categorias', label: 'Categorías de gastos', views: ['finanzas'] },
    ],
  },
  {
    key: 'finanzas',
    label: 'Finanzas',
    icon: BarChart3,
    items: [
      { href: '/administracion/finanzas?ver=cobrar', label: 'Cuentas a cobrar', views: ['finanzas'] },
      { href: '/administracion/finanzas?ver=resultados', label: 'Estado de resultados', views: ['finanzas'] },
      { href: '/administracion/finanzas?ver=cuentas', label: 'Cuentas bancarias', views: ['finanzas'] },
      { href: '/administracion/finanzas?ver=flujo', label: 'Flujo de caja', views: ['finanzas'] },
      { href: '/administracion/finanzas?ver=conciliacion', label: 'Conciliación bancaria', views: ['finanzas'] },
      { href: '/administracion/finanzas?ver=otras', label: 'Otras transacciones', views: ['finanzas'] },
      { href: '/administracion/finanzas?ver=reportes', label: 'Reportes', views: ['finanzas'] },
      { href: '/administracion/contabilidad', label: 'Contabilidad', views: ['finanzas'] },
    ],
  },
  {
    key: 'personal',
    label: 'Personal',
    icon: Users,
    items: [
      { href: '/rh', label: 'Recursos Humanos', views: ['rh'], module: 'rh.base' },
      { href: '/configuracion/equipo', label: 'Equipo y accesos', views: ['configuracion'] },
      { href: '/configuracion/apps', label: 'Apps para instalar', views: ['configuracion'] },
    ],
  },
  {
    key: 'configuracion',
    label: 'Configuración',
    icon: Settings2,
    items: [
      { href: '/configuracion/operacion', label: 'Restaurante y cajas', views: ['configuracion'] },
      { href: '/administracion/pagos-cfdi', label: 'Cobros en línea', views: ['pagos_cfdi'] },
      { href: '/operacion/impresion', label: 'Impresión', views: ['impresion'] },
      {
        href: '/operacion/equipos',
        label: 'Equipos y mantenimiento',
        views: ['productos', 'inventario', 'finanzas', 'pagos_cfdi', 'rh'],
      },
      { href: '/administracion/suscripcion', label: 'Suscripción y plan', views: ['configuracion'] },
      { href: '/configuracion/alta-guiada', label: 'Alta guiada', views: ['configuracion'] },
      { href: '/configuracion/borrado-datos', label: 'Borrado de datos', views: ['configuracion'] },
    ],
  },
];

const COPILOT: MenuItem = { href: '/copiloto', label: 'Copiloto', views: ['copiloto'] };

/** Lista del menú abierta la última vez, para encontrarla igual al regresar a Mesas */
const OPEN_KEY = 'mesa-norte:menu:abierto:v1';

const pathOf = (href: string) => href.split('?')[0]!;

/** Opción del menú que corresponde a una dirección; sin coincidencia exacta, la de su módulo */
export function menuItemOf(href: string): { href: string; label: string } | null {
  const items = [COPILOT, ...MENU.flatMap((group) => group.items)];
  return (
    items.find((item) => item.href === href) ??
    items.find((item) => pathOf(item.href) === pathOf(href)) ??
    null
  );
}

interface SidebarMenuProps {
  currentHref: string;
  views: UserViewKey[];
  enabledModules?: string[];
  collapsed?: boolean;
  onExpand?: () => void;
  onNavigate?: () => void;
}

export function SidebarMenu({
  currentHref,
  views,
  enabledModules,
  collapsed = false,
  onExpand,
  onNavigate,
}: SidebarMenuProps) {
  const groups = MENU.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        item.views.some((view) => views.includes(view)) &&
        (!item.module || !enabledModules || enabledModules.includes(item.module)),
    ),
  })).filter((group) => group.items.length > 0);
  const [openKey, setOpenKey] = useState<string | null>(
    () => groups.find((g) => g.items.some((i) => i.href === currentHref))?.key ?? null,
  );
  useEffect(() => {
    const last = sessionStorage.getItem(OPEN_KEY);
    if (last && currentHref === '/operacion/mesas') setOpenKey(last);
  }, [currentHref]);
  const toggle = (key: string | null) => {
    setOpenKey(key);
    if (key) sessionStorage.setItem(OPEN_KEY, key);
    else sessionStorage.removeItem(OPEN_KEY);
  };

  return (
    <nav aria-label="Módulos" className="space-y-0.5">
      {COPILOT.views.some((view) => views.includes(view)) && (
        <Link
          href={COPILOT.href}
          onClick={onNavigate}
          title={COPILOT.label}
          aria-label={COPILOT.label}
          aria-current={currentHref === COPILOT.href ? 'page' : undefined}
          className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold md:min-h-[40px] ${
            currentHref === COPILOT.href
              ? 'bg-[#103D40] text-white'
              : 'text-[#162A32] hover:bg-[#F6F7F9]'
          } ${collapsed ? 'justify-center px-0' : ''}`}
        >
          <Sparkles className="h-5 w-5 shrink-0" aria-hidden="true" />
          {!collapsed && COPILOT.label}
        </Link>
      )}
      {groups.map((group) => {
        const Icon = group.icon;
        const open = !collapsed && openKey === group.key;
        return (
          <div key={group.key}>
            <button
              type="button"
              aria-expanded={open}
              aria-label={group.label}
              title={group.label}
              onClick={() => {
                if (collapsed) {
                  toggle(group.key);
                  onExpand?.();
                } else {
                  toggle(open ? null : group.key);
                }
              }}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left md:min-h-[40px] text-sm font-semibold text-[#162A32] hover:bg-[#F6F7F9] ${
                collapsed ? 'justify-center px-0' : ''
              }`}
            >
              <Icon className="h-5 w-5 shrink-0 text-[#48606A]" aria-hidden="true" />
              {!collapsed && (
                <>
                  <span className="flex-1">{group.label}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#48606A] transition-transform ${open ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </>
              )}
            </button>
            {open && (
              <div className="ml-[22px] border-l border-[#DFE5E8] py-1 pl-2">
                {group.items.map((item) => {
                  const current = item.href === currentHref;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={(e) => {
                        sessionStorage.setItem(OPEN_KEY, group.key);
                        // Otra sección de la misma pantalla: se abre de nuevo para que la muestre
                        const { pathname, search } = window.location;
                        const plain = !e.ctrlKey && !e.metaKey && !e.shiftKey;
                        if (plain && pathOf(item.href) === pathname && item.href !== pathname + search) {
                          e.preventDefault();
                          window.location.assign(item.href);
                        }
                        onNavigate?.();
                      }}
                      aria-current={current ? 'page' : undefined}
                      className={`flex min-h-[44px] items-center rounded-lg px-3 py-1 text-sm md:min-h-[34px] font-medium ${
                        current
                          ? 'bg-[#103D40] text-white'
                          : 'text-[#162A32] hover:bg-[#F6F7F9]'
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
