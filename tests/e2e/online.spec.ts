import { expect, test, type Browser, type Page } from '@playwright/test';
import { CHARACTERS } from '../../src/data/online';

type Character = (typeof CHARACTERS)[number];

async function join(page: Page, name: string, character = 'Gato'): Promise<number> {
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await page.locator('#start-online-btn').click();
  await page.getByLabel('Tu nombre').fill(name);
  await page.locator('.start-characters').getByText(character).click();
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'playing');
  return page.evaluate(() => window.__ccc!.online()!.id);
}

const me = (page: Page) => page.evaluate(() => window.__ccc!.online()!);
const other = (page: Page, id: number) => page.evaluate((id) => window.__ccc!.online()!.players.find((p) => p.id === id) ?? null, id);

/** Lleva al gatito a (x, z) a una velocidad que el servidor acepta. */
async function goTo(page: Page, x: number, z: number): Promise<void> {
  await page.evaluate(
    ({ x, z }) =>
      new Promise<void>((done) => {
        let last = performance.now();
        const timer = setInterval(() => {
          const p = window.__ccc!.playerPosition();
          const now = performance.now();
          const step = ((now - last) / 1000) * 9;
          last = now;
          const d = Math.hypot(x - p.x, z - p.z);
          const k = d <= step ? 1 : step / d;
          window.__ccc!.teleport(p.x + (x - p.x) * k, 0.2, p.z + (z - p.z) * k);
          if (k < 1) return;
          clearInterval(timer);
          done();
        }, 16);
      }),
    { x, z },
  );
}

/** Dos jugadores que ya se ven entre sí. */
async function pair(browser: Browser, characters: [string, string] = ['Gato', 'Gato']) {
  // Dos juegos a la vez sin GPU: con ventanas chicas los cuadros salen a tiempo.
  const viewport = process.env.SHOTS ? { width: 960, height: 540 } : { width: 480, height: 270 };
  const [a, b] = await Promise.all([browser.newPage({ viewport }), browser.newPage({ viewport })]);
  const errors: string[] = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(String(e)));
  const [idA, idB] = await Promise.all([join(a, 'Ana', characters[0]), join(b, 'Beto', characters[1])]);
  await expect.poll(async () => (await other(a, idB))?.name).toBe('Beto');
  await expect.poll(async () => (await other(b, idA))?.name).toBe('Ana');
  return { a, b, idA, idB, errors };
}

test.describe('multijugador', () => {
  test.skip(({ isMobile }) => isMobile, 'el mundo es uno solo: alcanza con un proyecto');

  test('dos jugadores se ven, comparten las armas del suelo y se hieren', async ({ browser }) => {
    test.setTimeout(120_000);
    const { a, b, idA, idB, errors } = await pair(browser);

    // Ana toma la AK-47: Beto deja de verla en el suelo y la ve en su mano.
    const box = await a.evaluate(() => window.__ccc!.pickups().find((p) => p.weapon === 'ak47' && p.kind === 'weapon' && p.available)!);
    await goTo(a, box.x, box.z);
    await expect.poll(() => a.evaluate(() => window.__ccc!.weapons().owned)).toContain('ak47');
    await expect.poll(() => b.evaluate((id) => window.__ccc!.pickups().find((p) => p.id === id)!.available, box.id)).toBe(false);
    await expect.poll(async () => (await other(b, idA))?.weapon).toBe('ak47');

    // Frente a frente en la calle: Ana dispara hasta que Beto cae y luego reaparece.
    await Promise.all([goTo(a, -21, -9), goTo(b, -21, -6)]);
    await expect.poll(async () => Math.abs(((await other(a, idB))?.z ?? 99) + 6)).toBeLessThan(0.3);
    await a.evaluate(() => window.__ccc!.aimAt(-21, -6));
    await a.keyboard.down('KeyK');
    await expect.poll(async () => (await me(b)).dead, { timeout: 15_000 }).toBe(true);
    if (process.env.SHOTS) for (const [p, n] of [[a, 'ana'], [b, 'beto']] as const) await p.screenshot({ path: `${process.env.SHOTS}/pelea-${n}.png` });
    await a.keyboard.up('KeyK');
    // Los dos ven las mismas partes arrancadas, y al reaparecer vuelve entero.
    expect((await other(a, idB))?.lost).toEqual((await me(b)).lost);
    await expect(b.locator('.online-down')).toContainText('¡Caíste!');
    await expect(a.locator('.online-feed')).toContainText('Beto');
    await expect.poll(async () => me(b), { timeout: 15_000 }).toMatchObject({ dead: false, hp: 100, lost: [] });
    await expect.poll(async () => (await other(a, idB))?.lost).toEqual([]);

    await b.close();
    await expect.poll(async () => other(a, idB)).toBeNull();
    expect(errors).toEqual([]);
  });

  test('los peatones son pocos, los mismos para todos y se los puede herir', async ({ browser }) => {
    test.setTimeout(120_000);
    const { a, b, errors } = await pair(browser);
    const npcs = async (p: Page) => (await me(p)).players.filter((o) => o.npc);
    await expect.poll(async () => (await npcs(a)).length).toBe(16);
    expect((await npcs(b)).map((o) => o.id)).toEqual((await npcs(a)).map((o) => o.id));
    await expect(a.locator('.online-count')).toHaveText(/^\d en línea$/);

    // Ana dispara al que tenga más cerca hasta herir a uno: Beto ve la misma herida.
    const wounded = async (p: Page) => (await npcs(p)).find((o) => o.hp < 100)?.id;
    await expect
      .poll(
        async () => {
          const at = await a.evaluate(() => window.__ccc!.playerPosition());
          const d = (o: { x: number; z: number }) => Math.hypot(o.x - at.x, o.z - at.z);
          const t = (await npcs(a)).reduce((p, q) => (d(q) < d(p) ? q : p));
          await goTo(a, t.x, t.z - 3);
          await a.evaluate(() => window.__ccc!.face(0));
          if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/peaton.png` });
          // Auto-apuntado: no depende de dónde estaba el peatón al leer su posición.
          await a.keyboard.press('KeyK', { delay: 500 });
          return wounded(a);
        },
        { timeout: 60_000 },
      )
      .toBeDefined();
    const id = (await wounded(a))!;
    await expect.poll(async () => (await other(b, id))!.hp).toBeLessThan(100);
    await expect
      .poll(async () => {
        const [sa, sb] = await Promise.all([other(a, id), other(b, id)]);
        return Math.hypot(sa!.x - sb!.x, sa!.z - sb!.z);
      }, { timeout: 15_000 })
      .toBeLessThan(1);
    expect(errors).toEqual([]);
  });

  test('los autos se comparten', async ({ browser }) => {
    test.setTimeout(120_000);
    const { a, b, idA, idB, errors } = await pair(browser);

    // Ana maneja y Beto ve moverse el mismo auto con ella adentro.
    const car = await a.evaluate(() => window.__ccc!.vehicles().find((v) => v.id === 'compact-plaza-s')!);
    const seen = () => b.evaluate(() => window.__ccc!.vehicles().find((v) => v.id === 'compact-plaza-s')!);
    await goTo(a, car.x, car.z - 1.6);
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => window.__ccc!.driving()?.vehicleId)).toBe('compact-plaza-s');
    await a.keyboard.down('KeyW');
    await expect.poll(async () => Math.hypot((await seen()).x - car.x, (await seen()).z - car.z), { timeout: 15_000 }).toBeGreaterThan(3);
    await a.keyboard.up('KeyW');
    expect((await other(b, idA))?.car).toBe(0);
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => window.__ccc!.driving())).toBeNull();
    // Al frenar, los dos lo ven en el mismo lugar.
    await expect
      .poll(async () => {
        const [va, vb] = [await a.evaluate(() => window.__ccc!.vehicles().find((v) => v.id === 'compact-plaza-s')!), await seen()];
        return Math.hypot(va.x - vb.x, va.z - vb.z);
      }, { timeout: 15_000 })
      .toBeLessThan(0.1);


    // Beto toca una vez con Ana adentro: va de pasajero y Ana sigue al volante.
    await expect.poll(async () => Math.abs((await seen()).speed), { timeout: 15_000 }).toBeLessThan(0.6);
    const at = await seen();
    // Ana se bajó en marcha y el auto siguió rodando: hay que alcanzarlo. Por el sur, porque al norte hay otro auto estacionado.
    await Promise.all([goTo(a, at.x + 1, at.z + 1.6), goTo(b, at.x, at.z + 1.6)]);
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => window.__ccc!.driving()?.vehicleId)).toBe('compact-plaza-s');
    await b.keyboard.press('KeyE');
    await expect.poll(() => b.evaluate(() => window.__ccc!.driving()?.vehicleId)).toBe('compact-plaza-s');
    expect((await me(b)).passenger).toBe(true);
    expect(await a.evaluate(() => window.__ccc!.driving()?.vehicleId)).toBe('compact-plaza-s');
    expect((await other(a, idB))?.car).toBe(0);
    const from = await seen();
    await a.keyboard.down('KeyS');
    await expect.poll(async () => Math.hypot((await seen()).x - from.x, (await seen()).z - from.z), { timeout: 15_000 }).toBeGreaterThan(1);
    await a.keyboard.up('KeyS');
    await expect.poll(async () => Math.abs((await seen()).speed), { timeout: 15_000 }).toBeLessThan(0.6);
    if (process.env.SHOTS) await b.screenshot({ path: `${process.env.SHOTS}/pasajero.png` });
    await b.keyboard.press('KeyE');
    await expect.poll(() => b.evaluate(() => window.__ccc!.driving())).toBeNull();
    expect(await a.evaluate(() => window.__ccc!.driving()?.vehicleId)).toBe('compact-plaza-s');

    // Dos toques seguidos: la baja y maneja él.
    await b.evaluate(
      () =>
        new Promise<void>((done) => {
          const tap = () => ['keydown', 'keyup'].forEach((t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyE' })));
          // El segundo toque va apenas el juego registró el primero: sin GPU, dos muy juntos caen en el mismo cuadro.
          const second = () => {
            if (document.querySelector('.btn-action')!.textContent !== '¡Robar!') return void requestAnimationFrame(second);
            tap();
            done();
          };
          tap();
          second();
        }),
    );
    await expect.poll(() => b.evaluate(() => window.__ccc!.driving()?.vehicleId)).toBe('compact-plaza-s');
    expect((await me(b)).passenger).toBe(false);
    await expect.poll(() => a.evaluate(() => window.__ccc!.driving())).toBeNull();
    await expect(a.locator('.online-feed')).toContainText('Beto te robó el auto');

    expect(errors).toEqual([]);
  });

  test('cada jugador se ve con el personaje que eligió', async ({ browser }) => {
    test.setTimeout(120_000);
    for (const [first, second] of [['giraffe', 'duck'], ['capybara', 'cat']] as const) {
      const [ca, cb] = [first, second].map((id) => CHARACTERS.find((c) => c.id === id)!) as [Character, Character];
      const { a, b, idA, idB, errors } = await pair(browser, [ca.name, cb.name]);
      expect((await other(b, idA))?.character).toBe(ca.id);
      expect((await other(a, idB))?.character).toBe(cb.id);
      expect(await a.evaluate(() => window.__ccc!.modelHeight())).toBeCloseTo(ca.height);
      expect(await b.evaluate(() => window.__ccc!.modelHeight())).toBeCloseTo(cb.height);
      if (process.env.SHOTS) {
        await Promise.all([goTo(a, -21, -9), goTo(b, -21, -7.5)]);
        await a.waitForTimeout(1500);
        await a.screenshot({ path: `${process.env.SHOTS}/${first}-${second}.png` });
        const car = await a.evaluate(() => window.__ccc!.vehicles().find((v) => v.kind === 'scooter')!);
        await goTo(a, car.x, car.z - 1);
        await a.keyboard.press('KeyE');
        await a.waitForTimeout(1500);
        await a.screenshot({ path: `${process.env.SHOTS}/${first}-scooter.png` });
      }
      expect(errors).toEqual([]);
      await Promise.all([a.close(), b.close()]);
    }
  });

  test('sin nombre no se entra y se puede volver al modo de un jugador', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
    await page.locator('#start-online-btn').click();
    // Las letras de los controles también se pueden escribir.
    await page.keyboard.type('wasd e');
    await expect(page.getByLabel('Tu nombre')).toHaveValue('wasd e');
    await page.getByLabel('Tu nombre').fill('   ');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.locator('.start-status')).toContainText('Escribe un nombre');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu.png` });
    await page.getByRole('button', { name: 'Volver' }).click();
    await page.locator('#start-play-btn').click();
    await expect.poll(() => page.evaluate(() => window.__ccc!.pedestrians().length)).toBeGreaterThan(5);
    expect(await page.evaluate(() => window.__ccc!.online())).toBeNull();
  });
});
