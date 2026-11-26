# QualiAr Rio Preto

Protótipo web para consultar a qualidade do ar em São José do Rio Preto (SP). A tela reúne medições da estação da CETESB/QUALAR e calcula o IQAr pelas faixas brasileiras. Quando faltam medições, mostra uma previsão da Open-Meteo separada dos dados medidos.

## Executar

É necessário ter Python 3 instalado. O projeto usa bibliotecas que já vêm com o Python, então não precisa instalar pacotes adicionais.

Na pasta do projeto, execute:

```powershell
python server.py
```

Se o comando `python` não estiver configurado no Windows, tente `py server.py`. Depois, acesse [http://localhost:8000](http://localhost:8000).

## Abrir em um celular

O computador e o celular precisam estar na mesma rede Wi-Fi. No PowerShell, inicie o servidor assim:

```powershell
$env:QUALIAR_HOST = "0.0.0.0"
python server.py
```

No celular, abra o endereço IP local do computador seguido de `:8000`. O firewall pode pedir autorização para a conexão.

## Fontes e limites

- As medições vêm da [CETESB/QUALAR](https://servicos.cetesb.sp.gov.br/arcgis/rest/services/QUALAR/CETESB_QUALAR/MapServer).
- A previsão vem da [Open-Meteo](https://open-meteo.com/en/docs/air-quality-api); ela é uma estimativa de modelo, não uma medição da estação.
- A medição representa o local da estação e não cada rua ou bairro. O aplicativo é um protótipo informativo.

## Arquivos

- `server.py`: servidor local e consulta às fontes de dados.
- `app/`: interface, estilos, cálculo no navegador e arquivos para instalação.
