import { describe, expect, it } from 'vitest';

import { buildChurchPayload, buildChurchUsageMap, initialChurchForm, prefillChurchForm, sortChurches } from './form';

describe('churches form helpers', () => {
  it('builds church payload trimming text and validating coordinates', () => {
    const payload = buildChurchPayload({
      name: '  Igreja da Floresta  ',
      city: ' Rio Branco ',
      state: ' AC ',
      country: ' Brasil ',
      category: 'other',
      lineage: ' Barquinha ',
      leaderName: ' Maria Silva ',
      leaderEmail: ' maria@example.org ',
      churchEmail: ' igreja@example.org ',
      observations: ' nota ',
      lat: ' -9.974 ',
      lng: ' invalido '
    });

    expect(payload).toEqual({
      name: 'Igreja da Floresta',
      city: 'Rio Branco',
      state: 'AC',
      country: 'Brasil',
      lineage: 'Barquinha',
      category: 'other',
      leaderName: 'Maria Silva',
      leaderEmail: 'maria@example.org',
      churchEmail: 'igreja@example.org',
      observations: 'nota',
      lat: -9.974,
      lng: undefined
    });
  });

  it('prefills and sorts churches consistently', () => {
    const form = prefillChurchForm({
      id: '2',
      name: 'Centro',
      city: 'Rio Branco',
      leaderName: 'João Souza',
      leaderEmail: 'joao@example.org',
      churchEmail: 'centro@example.org',
      lat: -9.9,
      lng: -67.8
    } as import('../../lib/works').ChurchInfo);

    expect(form.name).toBe('Centro');
    expect(form.leaderName).toBe('João Souza');
    expect(form.leaderEmail).toBe('joao@example.org');
    expect(form.churchEmail).toBe('centro@example.org');
    expect(form.lat).toBe('-9.9');
    expect(sortChurches([{ id: 'b', name: 'Zulu' }, { id: 'a', name: 'Alpha' }] as import('../../lib/works').ChurchInfo[]).map(item => item.name)).toEqual([
      'Alpha',
      'Zulu'
    ]);
  });

  it('stores the category, with ICEFLU as the line unless another one is named', () => {
    expect(initialChurchForm.category).toBe('iceflu');
    expect(buildChurchPayload({ ...initialChurchForm, name: 'Casa', lineage: 'Barquinha' })).toMatchObject({ category: 'iceflu', lineage: 'ICEFLU' });
    expect(buildChurchPayload({ ...initialChurchForm, name: 'Casa', category: 'other', lineage: '  ' }).lineage).toBeUndefined();
    expect(buildChurchPayload({ ...initialChurchForm, name: 'Casa', category: 'approaching', lineage: 'CEFLI' }))
      .toMatchObject({ category: 'approaching', lineage: undefined });
  });

  it('opens a church saved before categories with the one its line implies', () => {
    const church = { id: '1', name: 'Casa' };
    expect(prefillChurchForm({ ...church, lineage: ' iceflu ' })).toMatchObject({ category: 'iceflu', lineage: '' });
    expect(prefillChurchForm({ ...church, lineage: 'UdV' })).toMatchObject({ category: 'other', lineage: 'UdV' });
    expect(prefillChurchForm(church)).toMatchObject({ category: 'iceflu', lineage: '' });
    expect(prefillChurchForm({ ...church, lineage: 'ICEFLU', category: 'approaching' })).toMatchObject({ category: 'approaching', lineage: '' });
  });

  it('aggregates usage stats from sessions and users', () => {
    const usage = buildChurchUsageMap(
      [
        { churchId: 'i1' },
        { churchId: 'i2' },
        { churchId: 'i2' },
        { churchId: '' }
      ],
      [
        { uid: 'u1', currentChurchId: 'i1', initiationChurchId: 'i2' },
        { uid: 'u2', currentChurchId: 'i2', initiationChurchId: 'i2' }
      ]
    );

    expect(usage.get('i1')).toEqual({
      worksResponsible: 1,
      membersCurrentChurch: 1,
      membersInitiationChurch: 0
    });
    expect(usage.get('i2')).toEqual({
      worksResponsible: 2,
      membersCurrentChurch: 1,
      membersInitiationChurch: 2
    });
  });
});
