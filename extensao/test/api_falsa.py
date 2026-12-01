# API falsa compatível com OpenAI + página de teste
import json, http.server, threading
estado={"n":0,"pedidos":[]}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def _json(self,o,code=200):
        b=json.dumps(o).encode(); self.send_response(code); self.send_header("Content-Type","application/json"); self.send_header("Access-Control-Allow-Origin","*"); self.end_headers(); self.wfile.write(b)
    def do_OPTIONS(self):
        self.send_response(204); self.send_header("Access-Control-Allow-Origin","*"); self.send_header("Access-Control-Allow-Headers","*"); self.end_headers()
    def do_GET(self):
        if self.path.startswith("/v1/models"): return self._json({"data":[{"id":"modelo-teste"},{"id":"outro"}]})
        b=b"<html><head><title>Pagina Teste</title></head><body><h1>Escola KTN</h1><p>Prova de calculo na sexta.</p><a href='https://nubank.com.br'>banco</a></body></html>"
        self.send_response(200); self.send_header("Content-Type","text/html"); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        corpo=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        estado["pedidos"].append(corpo)
        msgs=corpo["messages"]; tools=[m for m in msgs if m["role"]=="tool"]
        if not tools:
            return self._json({"choices":[{"message":{"content":None,"tool_calls":[
              {"id":"a","type":"function","function":{"name":"listar_abas","arguments":"{}"}},
              {"id":"b","type":"function","function":{"name":"extrair_texto","arguments":"{}"}},
              {"id":"c","type":"function","function":{"name":"abrir_aba","arguments":json.dumps({"url":"https://nubank.com.br"})}}]}}],"usage":{"prompt_tokens":10,"completion_tokens":5}})
        txt={m["tool_call_id"]:m["content"] for m in tools}
        return self._json({"choices":[{"message":{"content":"RESUMO: "+("calculo" if "calculo" in txt["b"] else "??")+" | banco: "+("bloqueado" if "protegido" in txt["c"] else "LIBERADO")+" | abas: "+("ok" if "Pagina Teste" in txt["a"] else "??")}}],"usage":{"prompt_tokens":20,"completion_tokens":5}})
srv=http.server.ThreadingHTTPServer(("127.0.0.1",8765),H)
threading.Thread(target=srv.serve_forever,daemon=True).start()
