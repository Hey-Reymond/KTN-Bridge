# Teste de ponta a ponta do painel de IA (modo sem hub) no Chromium real, com uma API falsa.
# Rode: node extensao/scripts/build.mjs && pip install playwright && playwright install chromium && python3 extensao/test/painel_e2e.py
import asyncio, sys, json
import os; sys.path.insert(0, os.path.dirname(__file__))
import api_falsa as fake
from playwright.async_api import async_playwright
EXT=os.path.join(os.path.dirname(__file__), "..", "dist", "chromium")
async def main():
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(os.path.join(os.path.dirname(__file__), ".perfil"), headless=True, channel="chromium", args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}", "--headless=new"])
        sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event("serviceworker", timeout=15000)
        ext_id = sw.url.split("/")[2]
        pagina = await ctx.new_page(); await pagina.goto("http://127.0.0.1:8765/escola")
        painel = await ctx.new_page(); erros=[]
        painel.on("pageerror", lambda e: erros.append(str(e)))
        await painel.goto(f"chrome-extension://{ext_id}/painel.html")
        await painel.wait_for_timeout(500)
        assert await painel.is_visible("#config"), "sem conta: abre a configuração"
        await painel.select_option("#selProv","outro")
        await painel.fill("#inpBase","http://127.0.0.1:8765/v1")
        await painel.click("#btnModelos"); await painel.wait_for_timeout(800)
        
        assert await painel.input_value("#selModelo") in ("modelo-teste","outro"), (await painel.input_value("#selModelo"), await painel.input_value("#inpBase"))
        await painel.select_option("#selModelo","modelo-teste")
        await painel.click("#formConta button[type=submit]"); await painel.wait_for_timeout(300)
        assert await painel.is_visible("#chat")
        # traz a aba da escola para frente (a ativa é a do teste)
        await pagina.bring_to_front()
        await painel.fill("#txt","resume a pagina"); await painel.press("#txt","Enter")
        await painel.wait_for_selector(".msg.ia", timeout=20000)
        resp = await painel.inner_text(".msg.ia")
        passos = await painel.locator(".passo").all_inner_texts()
        
        assert resp == "RESUMO: calculo | banco: bloqueado | abas: ok", resp
        assert not any(k.startswith("ktn_chave_") for k in await sw.evaluate("chrome.storage.local.get(null).then(Object.keys)")), "chave não lembrada fica fora do disco"
        print("OK: painel de IA (cadastro, modelos, ferramentas na página real, banco bloqueado, chave só na sessão).")
        print("RESPOSTA:", resp); print("PASSOS:", passos); print("ERROS:", erros)
        corpo = fake.estado["pedidos"][-1]
        print("tools enviadas:", len(corpo["tools"]), "| sistema:", corpo["messages"][0]["content"][:50])
        # chave nao fica em storage.local quando 'lembrar' desmarcado
        loc = await sw.evaluate("chrome.storage.local.get(null)")
        print("local keys:", [k for k in loc])
        await ctx.close()
asyncio.run(main())
