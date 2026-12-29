import type {
  BranchOperationalConfig,
  CatalogCategory,
  CatalogProduct,
  ModifierGroup,
} from '@mesa-norte/contracts';

const SEED_TS = '2026-12-16T23:30:00.000Z';

export function createInitialModifierTemplatesByOrg(): Record<string, ModifierGroup[]> {
  return {
    'org-brisa': [
      {
        id: 'tpl-proteina',
        name: 'Proteína',
        required: false,
        minSelect: 0,
        maxSelect: 3,
        options: [
          { id: 'tpl-opt-camaron', name: 'Camarón', priceCents: 3400, available: true },
          { id: 'tpl-opt-pulpo', name: 'Pulpo', priceCents: 3000, available: true },
          { id: 'tpl-opt-res', name: 'Res', priceCents: 2500, available: true },
        ],
      },
      {
        id: 'tpl-extras-sushi',
        name: 'Extras Sushi',
        required: false,
        minSelect: 0,
        maxSelect: 2,
        options: [
          { id: 'tpl-opt-queso', name: 'Queso crema extra', priceCents: 1500, available: true },
          { id: 'tpl-opt-aguacate', name: 'Aguacate extra', priceCents: 1500, available: true },
          { id: 'tpl-opt-tampico', name: 'Tampico encima', priceCents: 2000, available: true },
          { id: 'tpl-opt-sin-aguacate', name: 'Sin aguacate', priceCents: 0, available: true },
        ],
      },
    ],
    'org-faro': [
      {
        id: 'tpl-faro-picante',
        name: 'Nivel de picante',
        required: true,
        minSelect: 1,
        maxSelect: 1,
        options: [
          { id: 'tpl-faro-suave', name: 'Suave', priceCents: 0, available: true },
          { id: 'tpl-faro-medio', name: 'Medio', priceCents: 0, available: true },
          { id: 'tpl-faro-bravo', name: 'Muy picoso', priceCents: 0, available: true },
        ],
      },
    ],
  };
}

export function createInitialCategoriesByOrg(): Record<string, CatalogCategory[]> {
  return {
    'org-brisa': [
      { id: 'cat-sushi', name: 'Sushi y Rollos', sortOrder: 1, active: true },
      { id: 'cat-mariscos', name: 'Mariscos', sortOrder: 2, active: true },
      { id: 'cat-bebidas', name: 'Bebidas', sortOrder: 3, active: true },
      { id: 'cat-combos', name: 'Combos', sortOrder: 4, active: true },
    ],
    'org-faro': [
      { id: 'cat-faro-mariscos', name: 'Mariscos', sortOrder: 1, active: true },
      { id: 'cat-faro-bebidas', name: 'Bebidas', sortOrder: 2, active: true },
    ],
  };
}

export function createInitialProductsByOrg(): Record<string, CatalogProduct[]> {
  return {
    'org-brisa': [
      {
        id: 'prod-california',
        sku: 'SUS-001',
        name: 'California',
        categoryId: 'cat-sushi',
        basePriceCents: 15000,
        costCents: 4800,
        costMode: 'manual',
        branchChannelPrices: [
          { branchId: 'branch-brisa-centro', channel: 'mesa', priceCents: 15000 },
          { branchId: 'branch-brisa-centro', channel: 'domicilio', priceCents: 19500 },
          { branchId: 'branch-brisa-dorada', channel: 'mesa', priceCents: 16000 },
          { branchId: 'branch-brisa-dorada', channel: 'domicilio', priceCents: 20800 },
        ],
        description: 'Rollo clásico de surimi, pepino, aguacate y queso crema.',
        imageUrl: null,
        prepTimeMinutes: 12,
        platformMarkupPercent: 30,
        allowSellAlone: true,
        onlineVisibility: 'by_category',
        trackStock: false,
        sellWithoutStock: true,
        isCombo: false,
        comboItems: [],
        isFavorite: true,
        available: true,
        prepAreaId: 'prep-brisa-barra-fria',
        variants: [
          { id: 'var-cal-nat', name: 'Natural', priceDeltaCents: 0 },
          { id: 'var-cal-emp', name: 'Empanizado', priceDeltaCents: 1500 },
        ],
        modifierGroups: [
          {
            id: 'grp-cal-extras',
            name: 'Extras opcionales (máx. 2)',
            required: false,
            minSelect: 0,
            maxSelect: 2,
            options: [
              { id: 'opt-queso-extra', name: 'Queso crema extra', priceCents: 1500, available: true },
              { id: 'opt-aguacate-extra', name: 'Aguacate extra', priceCents: 1500, available: true },
              { id: 'opt-tampico', name: 'Tampico encima', priceCents: 2000, available: true },
              { id: 'opt-sin-aguacate', name: 'Sin aguacate', priceCents: 0, available: true },
            ],
          },
        ],
        updatedAt: SEED_TS,
      },
      {
        id: 'prod-rollo-pacifico',
        sku: 'SUS-002',
        name: 'Rollo Pacífico',
        categoryId: 'cat-sushi',
        basePriceCents: 17500,
        costCents: 5600,
        costMode: 'manual',
        branchChannelPrices: [
          { branchId: 'branch-brisa-centro', channel: 'domicilio', priceCents: 22800 },
        ],
        description: 'Camarón empanizado, tampico y salsa de anguila.',
        imageUrl: null,
        prepTimeMinutes: 15,
        platformMarkupPercent: 30,
        allowSellAlone: true,
        onlineVisibility: 'by_category',
        trackStock: false,
        sellWithoutStock: true,
        isCombo: false,
        comboItems: [],
        isFavorite: true,
        available: true,
        prepAreaId: 'prep-brisa-barra-fria',
        variants: [],
        modifierGroups: [
          {
            id: 'grp-pac-salsa',
            name: 'Salsa obligatoria',
            required: true,
            minSelect: 1,
            maxSelect: 1,
            options: [
              { id: 'opt-salsa-anguila', name: 'Salsa de anguila', priceCents: 0, available: true },
              { id: 'opt-salsa-chipotle', name: 'Aderezo chipotle', priceCents: 0, available: true },
            ],
          },
        ],
        updatedAt: SEED_TS,
      },
      {
        id: 'prod-aguachile-verde',
        sku: 'MAR-001',
        name: 'Aguachile Verde',
        categoryId: 'cat-mariscos',
        basePriceCents: 19500,
        costCents: 6800,
        costMode: 'manual',
        branchChannelPrices: [
          { branchId: 'branch-brisa-centro', channel: 'domicilio', priceCents: 25400 },
        ],
        description: 'Camarón fresco curtido en limón, chile serrano, pepino y cebolla morada.',
        imageUrl: null,
        prepTimeMinutes: 10,
        platformMarkupPercent: 30,
        allowSellAlone: true,
        onlineVisibility: 'by_category',
        trackStock: false,
        sellWithoutStock: true,
        isCombo: false,
        comboItems: [],
        isFavorite: true,
        available: true,
        prepAreaId: 'prep-brisa-barra-fria',
        variants: [
          { id: 'var-ag-med', name: 'Media orden', priceDeltaCents: -4000 },
          { id: 'var-ag-com', name: 'Orden completa', priceDeltaCents: 0 },
        ],
        modifierGroups: [
          {
            id: 'grp-ag-picante',
            name: 'Nivel de picante',
            required: true,
            minSelect: 1,
            maxSelect: 1,
            options: [
              { id: 'opt-pic-suave', name: 'Suave', priceCents: 0, available: true },
              { id: 'opt-pic-medio', name: 'Medio', priceCents: 0, available: true },
              { id: 'opt-pic-bravo', name: 'Muy picoso', priceCents: 0, available: true },
            ],
          },
        ],
        updatedAt: SEED_TS,
      },
      {
        id: 'prod-tacos-gobernador',
        sku: 'MAR-002',
        name: 'Tacos Gobernador',
        categoryId: 'cat-mariscos',
        basePriceCents: 14500,
        costCents: 4500,
        costMode: 'manual',
        branchChannelPrices: [
          { branchId: 'branch-brisa-centro', channel: 'domicilio', priceCents: 18900 },
        ],
        description: 'Orden de 2 tacos dorados de camarón guisado con queso fundido.',
        imageUrl: null,
        prepTimeMinutes: 14,
        platformMarkupPercent: 30,
        allowSellAlone: true,
        onlineVisibility: 'by_category',
        trackStock: false,
        sellWithoutStock: true,
        isCombo: false,
        comboItems: [],
        isFavorite: false,
        available: true,
        prepAreaId: 'prep-brisa-cocina',
        variants: [],
        modifierGroups: [],
        updatedAt: SEED_TS,
      },
      {
        id: 'prod-refresco',
        sku: 'BEB-001',
        name: 'Refresco',
        categoryId: 'cat-bebidas',
        basePriceCents: 3500,
        costCents: 1200,
        costMode: 'manual',
        branchChannelPrices: [
          { branchId: 'branch-brisa-centro', channel: 'domicilio', priceCents: 4600 },
        ],
        description: 'Lata o botella de 355 ml bien fría.',
        imageUrl: null,
        prepTimeMinutes: 2,
        platformMarkupPercent: 30,
        allowSellAlone: true,
        onlineVisibility: 'by_category',
        trackStock: true,
        sellWithoutStock: false,
        isCombo: false,
        comboItems: [],
        isFavorite: true,
        available: true,
        prepAreaId: 'prep-brisa-bebidas',
        variants: [],
        modifierGroups: [],
        updatedAt: SEED_TS,
      },
      {
        id: 'prod-combo-puerto',
        sku: 'CMB-001',
        name: 'Combo Brisa del Puerto',
        categoryId: 'cat-combos',
        basePriceCents: 17500,
        costCents: null,
        costMode: 'auto_recipe',
        branchChannelPrices: [
          { branchId: 'branch-brisa-centro', channel: 'domicilio', priceCents: 22800 },
        ],
        description: 'Incluye 1 Rollo California + 1 Refresco frío (ahorro de $10).',
        imageUrl: null,
        prepTimeMinutes: 12,
        platformMarkupPercent: 30,
        allowSellAlone: true,
        onlineVisibility: 'visible',
        trackStock: false,
        sellWithoutStock: true,
        isCombo: true,
        comboItems: ['1× California', '1× Refresco 355 ml'],
        comboLines: [
          { productId: 'prod-california', quantity: 1 },
          { productId: 'prod-refresco', quantity: 1 },
        ],
        isFavorite: true,
        available: true,
        prepAreaId: 'prep-brisa-barra-fria',
        variants: [],
        modifierGroups: [],
        updatedAt: SEED_TS,
      },
    ],
    'org-faro': [
      {
        id: 'faro-aguachile-negro',
        sku: 'FARO-001',
        name: 'Aguachile Negro del Faro',
        categoryId: 'cat-faro-mariscos',
        basePriceCents: 24000,
        costCents: 8200,
        costMode: 'manual',
        branchChannelPrices: [
          { branchId: 'branch-faro-malecon', channel: 'domicilio', priceCents: 31200 },
        ],
        description: 'Receta de la casa con salsa negra y camarón cristal.',
        imageUrl: null,
        prepTimeMinutes: 11,
        platformMarkupPercent: 30,
        allowSellAlone: true,
        onlineVisibility: 'by_category',
        trackStock: false,
        sellWithoutStock: true,
        isCombo: false,
        comboItems: [],
        isFavorite: true,
        available: true,
        prepAreaId: 'prep-faro-cocina',
        variants: [],
        modifierGroups: [],
        updatedAt: SEED_TS,
      },
    ],
  };
}

export function createInitialConfigByBranch(): Record<string, BranchOperationalConfig> {
  return {
    'branch-brisa-centro': {
      branchId: 'branch-brisa-centro',
      registers: [
        { id: 'reg-brisa-centro-1', branchId: 'branch-brisa-centro', name: 'Caja Principal Salón', active: true },
        { id: 'reg-brisa-centro-2', branchId: 'branch-brisa-centro', name: 'Caja Terraza', active: true },
      ],
      shifts: [
        { id: 'shift-bc-1', branchId: 'branch-brisa-centro', name: 'Turno Matutino', startTime: '12:00', endTime: '17:00' },
        { id: 'shift-bc-2', branchId: 'branch-brisa-centro', name: 'Turno Vespertino', startTime: '17:00', endTime: '23:00' },
      ],
      prepAreas: [
        { id: 'prep-brisa-barra-fria', branchId: 'branch-brisa-centro', name: 'Barra Fría / Sushi', kind: 'cocina' },
        { id: 'prep-brisa-cocina', branchId: 'branch-brisa-centro', name: 'Cocina Caliente', kind: 'cocina' },
        { id: 'prep-brisa-bebidas', branchId: 'branch-brisa-centro', name: 'Barra de Bebidas', kind: 'barra' },
      ],
    },
    'branch-brisa-dorada': {
      branchId: 'branch-brisa-dorada',
      registers: [
        { id: 'reg-brisa-dorada-1', branchId: 'branch-brisa-dorada', name: 'Caja Zona Dorada', active: true },
      ],
      shifts: [
        { id: 'shift-bd-1', branchId: 'branch-brisa-dorada', name: 'Turno Vespertino', startTime: '13:00', endTime: '23:30' },
      ],
      prepAreas: [
        { id: 'prep-bd-cocina', branchId: 'branch-brisa-dorada', name: 'Cocina y Parrilla', kind: 'cocina' },
        { id: 'prep-bd-barra', branchId: 'branch-brisa-dorada', name: 'Barra Zona Dorada', kind: 'barra' },
      ],
    },
    'branch-faro-malecon': {
      branchId: 'branch-faro-malecon',
      registers: [
        { id: 'reg-faro-1', branchId: 'branch-faro-malecon', name: 'Caja Malecón', active: true },
      ],
      shifts: [
        { id: 'shift-faro-1', branchId: 'branch-faro-malecon', name: 'Turno Único', startTime: '11:00', endTime: '21:00' },
      ],
      prepAreas: [
        { id: 'prep-faro-cocina', branchId: 'branch-faro-malecon', name: 'Cocina El Faro', kind: 'cocina' },
      ],
    },
  };
}
