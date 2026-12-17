import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FloorWorkspace } from './FloorWorkspace';
import { LocalDemoDataSource } from '@/lib/floor-data-source';

describe('FloorWorkspace · Prueba guiada Fase 01', () => {
  let dataSource: LocalDemoDataSource;

  beforeEach(() => {
    window.localStorage.clear();
    dataSource = new LocalDemoDataSource('mesa-norte:ui-test:v1');
    dataSource.reset();
  });

  it('muestra 6 libres en el local, permite saltar de Salón a Mesa 10 en Terraza, editar Mesa 3 y restablecer', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<FloorWorkspace dataSource={dataSource} />);

    // 1. Verificar 6 libres en el local y 4 en Salón
    expect(await screen.findByText(/6 libres en el local/i)).toBeInTheDocument();
    const libresFilter = screen.getByRole('button', { name: /Libres\s*4/i });
    expect(libresFilter).toBeInTheDocument();

    // 2. Buscar 10 desde Salón y saltar a Terraza
    const searchInput = screen.getByLabelText(/Buscar mesa por número/i);
    await user.type(searchInput, '10');
    const jumpButton = screen.getByRole('button', {
      name: /Ir a Terraza y abrir Mesa 10/i,
    });
    await user.click(jumpButton);
    expect(screen.getAllByText(/Mesa 10/i).length).toBeGreaterThan(0);

    // 3. Regresar a Salón, abrir Mesa 3 y comprobar $335.00
    await user.click(screen.getByRole('tab', { name: /Salón/i }));
    const mesa3Buttons = screen.getAllByRole('button', { name: /Mesa 3, Salón/i });
    await user.click(mesa3Buttons[0]!);

    const totalEl = screen.getAllByTestId('table-detail-total')[0]!;
    expect(totalEl).toHaveTextContent('$335.00');

    // 4. Agregar un Refresco -> $370.00
    await user.click(
      screen.getAllByRole('button', { name: /Agregar producto/i })[0]!,
    );
    await user.click(
      screen.getAllByRole('button', { name: /Agregar Refresco/i })[0]!,
    );
    expect(screen.getAllByTestId('table-detail-total')[0]!).toHaveTextContent(
      '$370.00',
    );

    // 5. Simular recarga (unmount + remount) y verificar persistencia
    unmount();
    render(<FloorWorkspace dataSource={dataSource} />);
    const mesa3Reloaded = (
      await screen.findAllByRole('button', { name: /Mesa 3, Salón/i })
    )[0]!;
    await user.click(mesa3Reloaded);
    expect(screen.getAllByTestId('table-detail-total')[0]!).toHaveTextContent(
      '$370.00',
    );

    // 6. Impedir abrir Mesa 1 con 0 personas
    const mesa1Button = screen.getAllByRole('button', { name: /Mesa 1, Salón/i })[0]!;
    await user.click(mesa1Button);
    const guestsInput = screen.getAllByLabelText(/Número de personas/i)[0]!;
    await user.clear(guestsInput);
    await user.type(guestsInput, '0');
    await user.click(screen.getAllByRole('button', { name: /^Abrir mesa$/i })[0]!);
    expect(
      screen.getAllByRole('alert').some((el) => /al menos 1 persona/i.test(el.textContent ?? '')),
    ).toBe(true);

    // 7. Restablecer demo devuelve Mesa 3 a $335.00
    const resetButtons = screen.getAllByRole('button', { name: /Restablecer/i });
    await user.click(resetButtons[0]!);
    const dialog = screen.getByRole('dialog', {
      name: /Restablecer demostración/i,
    });
    await user.click(within(dialog).getByRole('button', { name: /Sí, restablecer demo/i }));

    await user.click(screen.getAllByRole('button', { name: /Mesa 3, Salón/i })[0]!);
    expect(screen.getAllByTestId('table-detail-total')[0]!).toHaveTextContent(
      '$335.00',
    );
  });

  it('permite seleccionar un cuadrado vacío en el plano y crear una mesa redonda nueva', async () => {
    const user = userEvent.setup();
    render(<FloorWorkspace dataSource={dataSource} />);

    expect(await screen.findByText(/6 libres en el local/i)).toBeInTheDocument();

    // Fuera de "Editar plano", las casillas vacías están bloqueadas (no existen botones de crear mesa)
    expect(
      screen.queryByRole('button', {
        name: /Crear mesa en Salón, fila 1, columna 5/i,
      }),
    ).not.toBeInTheDocument();

    // Activar "Editar plano" para habilitar la creación en cuadros vacíos
    await user.click(screen.getByRole('button', { name: /Editar plano/i }));

    // Seleccionar casilla vacía (Salón, fila 1, columna 5)
    const emptyCell = screen.getByRole('button', {
      name: /Crear mesa en Salón, fila 1, columna 5/i,
    });
    await user.click(emptyCell);

    // Cambiar número a 21 y elegir forma Redonda
    const numInput = screen.getAllByLabelText(/Número/i)[0]!;
    await user.clear(numInput);
    await user.type(numInput, '21');

    const roundRadio = screen.getAllByRole('radio', { name: /Redonda/i })[0]!;
    await user.click(roundRadio);

    // Guardar
    const saveBtn = screen.getAllByRole('button', { name: /^Guardar$/i })[0]!;
    await user.click(saveBtn);

    // Verificar que aparece Mesa 21 con forma redonda en Salón y aumentan las libres a 7
    expect(
      screen.getAllByRole('button', { name: /Mesa 21, Salón, Libre, forma redonda/i })
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/7 libres en el local/i)).toBeInTheDocument();
  });

  it('permite crear una nueva sala con mesas y aplicar un cupón en Mesa 3', async () => {
    const user = userEvent.setup();
    render(<FloorWorkspace dataSource={dataSource} />);

    expect(await screen.findByText(/6 libres en el local/i)).toBeInTheDocument();

    // 1. Crear nueva sala "Barra"
    await user.click(screen.getByRole('button', { name: /Nueva sala/i }));
    const modal = screen.getByRole('dialog', { name: /Crear nueva sala/i });
    const nameInput = within(modal).getByLabelText(/Nombre de la sala/i);
    await user.type(nameInput, 'Barra');
    await user.click(within(modal).getByRole('button', { name: /^Crear sala$/i }));

    // 2. Crear una mesa en la nueva sala "Barra"
    const emptyCell = screen.getByRole('button', {
      name: /Crear mesa en Barra, fila 1, columna 1/i,
    });
    await user.click(emptyCell);
    await user.click(screen.getAllByRole('button', { name: /^Guardar$/i })[0]!);
    expect(screen.getByRole('tab', { name: /Barra \(1\)/i })).toBeInTheDocument();

    // 3. Ir a Salón, salir de edición, abrir Mesa 3 y aplicar cupón MAZATLAN50 (-$50)
    await user.click(screen.getByRole('button', { name: /Salir de edición/i }));
    await user.click(screen.getByRole('tab', { name: /Salón/i }));
    await user.click(screen.getAllByRole('button', { name: /Mesa 3, Salón/i })[0]!);
    expect(screen.getAllByTestId('table-detail-total')[0]!).toHaveTextContent('$335.00');

    await user.click(screen.getAllByRole('button', { name: /^Aplicar$/i })[0]!);
    await user.click(screen.getAllByRole('tab', { name: /Cupón/i })[0]!);
    await user.click(screen.getAllByRole('button', { name: /^MAZATLAN50$/i })[0]!);

    expect(screen.getAllByTestId('table-detail-total')[0]!).toHaveTextContent('$285.00');
  });
});
