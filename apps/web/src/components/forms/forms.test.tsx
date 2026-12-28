import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FORM_TEMPLATES,
  type FormListItem,
  type FormResponse,
  type PublicForm,
} from '@mesa-norte/contracts';
import { FormsPanel } from '@/components/forms/FormsPanel';
import { PublicFormView } from '@/components/forms/PublicFormView';
import { suiteApi } from '@/lib/suite-api';

beforeEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
  // jsdom no abre ventanas <dialog>
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});

const template = FORM_TEMPLATES.find((t) => t.key === 'satisfaccion')!;
const form: FormListItem = {
  ...template,
  id: 'f1',
  organizationId: 'org',
  branchId: 'b',
  slug: 'abc',
  thanks: 'Gracias',
  questions: template.questions.map((q, i) => ({ ...q, id: `q${i}` })),
  askPromos: true,
  showReview: true,
  alertAt: 3,
  active: true,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  responses: 1,
  averageRating: 4,
  lastResponseAt: '2026-12-02T00:00:00Z',
};

describe('Formularios del restaurante', () => {
  const show = (forms: FormListItem[]) => {
    vi.spyOn(suiteApi, 'forms').mockResolvedValue({ forms, googleReviewUrl: '' });
    render(<FormsPanel branchId="b" businessName="Brisa" />);
  };

  it('crea una encuesta desde la plantilla y muestra su enlace', async () => {
    show([]);
    const save = vi.spyOn(suiteApi, 'saveForm').mockResolvedValue({ form });
    fireEvent.click(await screen.findByRole('button', { name: 'Crear' }));
    fireEvent.click(screen.getByRole('button', { name: /¿Cómo te atendimos\?/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar pregunta 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    const link = (await screen.findByLabelText('Enlace')) as HTMLInputElement;
    expect(link.value).toBe(`${window.location.origin}/f/abc`);
    expect(save.mock.calls[0]![2]).toMatchObject({ kind: 'encuesta', alertAt: 3, askPromos: false });
    expect(save.mock.calls[0]![2].questions).toHaveLength(template.questions.length - 1);
  });

  it('la respuesta correcta sigue a su opción al quitar otra', async () => {
    show([]);
    const save = vi.spyOn(suiteApi, 'saveForm').mockResolvedValue({ form });
    fireEvent.click(await screen.findByRole('button', { name: 'Crear' }));
    fireEvent.click(screen.getByRole('button', { name: /Trivia/ }));
    fireEvent.click(screen.getAllByLabelText('La opción 3 es la correcta')[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Quitar opción 1' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]![2].questions![0]).toMatchObject({
      options: ['Tomate', 'Chile'],
      correct: 1,
    });
  });

  it('resume las respuestas y permite verlas una por una', async () => {
    show([form]);
    const response: FormResponse = {
      id: 'r1',
      organizationId: 'org',
      branchId: 'b',
      formId: 'f1',
      submissionId: 's',
      at: '2026-12-02T00:00:00Z',
      answers: [
        { questionId: 'q0', label: form.questions[0]!.label, kind: 'estrellas', value: ['4'] },
        { questionId: 'q3', label: form.questions[3]!.label, kind: 'texto', value: ['Más música'] },
      ],
      rating: 4,
      score: null,
      customerId: null,
      name: 'Lupita',
      phone: '6695550177',
      email: '',
      acceptsPromos: false,
    };
    vi.spyOn(suiteApi, 'formResponses').mockResolvedValue({ form, responses: [response] });
    fireEvent.click(await screen.findByRole('button', { name: /Ver respuestas de/ }));
    expect(await screen.findByText('Más música')).toBeTruthy();
    expect(screen.getAllByText(/4\.0 de 5/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Una por una' }));
    fireEvent.click(screen.getByRole('button', { name: /Ver respuesta de Lupita/ }));
    expect(screen.getByText('6695550177')).toBeTruthy();
  });
});

describe('Página pública', () => {
  const view: PublicForm = {
    business: 'Brisa',
    kind: form.kind,
    title: form.title,
    intro: form.intro,
    contact: form.contact,
    askPromos: true,
    questions: form.questions,
  };
  const rate = (n: number) => {
    for (const input of screen.getAllByLabelText(n === 1 ? '1 estrella' : `${n} estrellas`)) {
      fireEvent.click(input);
    }
  };

  it('pide lo que falta y envía las respuestas con la casilla sin marcar', async () => {
    vi.spyOn(suiteApi, 'publicForm').mockResolvedValue(view);
    const submit = vi
      .spyOn(suiteApi, 'submitForm')
      .mockRejectedValueOnce(new Error('Sin internet'))
      .mockResolvedValue({ thanks: 'Gracias', score: null, googleReviewUrl: 'https://g.page/r/x' });
    render(<PublicFormView slug="abc" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar' }));
    expect(screen.getByRole('alert').textContent).toContain('Falta contestar');
    expect(submit).not.toHaveBeenCalled();
    rate(2);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByText('Sin internet');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByRole('link', { name: 'Escribir reseña en Google' })).toBeTruthy();
    const [first, second] = submit.mock.calls.map(([, body]) => body);
    expect(first!.submissionId).toBe(second!.submissionId);
    expect(second).toMatchObject({ acceptsPromos: false, answers: { q0: ['2'], q1: ['2'] } });
  });

  it('explica cuando el enlace ya no sirve', async () => {
    vi.spyOn(suiteApi, 'publicForm').mockRejectedValue(new Error('Este formulario ya no está disponible.'));
    render(<PublicFormView slug="x" />);
    expect((await screen.findByRole('alert')).textContent).toContain('ya no está disponible');
  });
});
