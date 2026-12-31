import { redirect } from 'next/navigation';

/** El escáner se integró al cobro y a Clientes; los enlaces e iconos guardados siguen sirviendo */
export default function EscanearQrPage() {
  redirect('/operacion/clientes');
}
