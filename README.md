# QualiAr Rio Preto

O QualiAr Rio Preto é um protótipo para consultar a qualidade do ar em São José do Rio Preto (SP). Ele reúne dados de uma estação de medição e apresenta uma previsão para as próximas horas em uma área separada.

![Tela do QualiAr Rio Preto](docs/screenshots/tela-principal.png)

## O que o aplicativo mostra

- Leituras disponíveis de PM₂.₅, PM₁₀, O₃, NO₂, CO e SO₂.
- IQAr calculado pelas faixas brasileiras e uma legenda para entender cada faixa.
- Indicação do poluente que mais influenciou o índice exibido.
- Previsão do IQAr para as próximas 24 horas, identificada como estimativa de modelo.
- Horário das medições e aviso quando não há leitura disponível.

## Como entender a tela

1. Comece pelo IQAr: ele resume a qualidade do ar. Quanto maior o número, pior a qualidade; a palavra ao lado indica a faixa, como “Boa” ou “Moderada”.
2. A indicação “o que mais influenciou” mostra qual poluente definiu a faixa do índice naquele momento.
3. Nos cartões, o valor é a medição do poluente. A unidade e o horário aparecem junto; um traço indica que não havia leitura disponível.
4. O gráfico mostra uma estimativa para as próximas 24 horas. É uma previsão do modelo, não uma medição da estação.

## Tecnologias

- Python 3, com bibliotecas da instalação padrão, no servidor local.
- HTML, CSS e JavaScript na interface.
- Recursos de PWA, que permitem adicionar o app à tela inicial do celular pelo navegador.

## Como executar

Instale o Python 3. Na pasta do projeto, inicie o servidor:

```powershell
python server.py
```

No Windows, se `python` não funcionar, tente `py server.py`. Depois, abra [http://localhost:8000](http://localhost:8000) no navegador.

### Abrir no celular

Para testar no celular, conecte o computador e o aparelho à mesma rede Wi-Fi. No PowerShell, inicie o servidor com:

```powershell
$env:QUALIAR_HOST = "0.0.0.0"
python server.py
```

No navegador do celular, acesse o endereço IP local do computador seguido de `:8000`.

## Dados e limites

- As medições vêm da [CETESB/QUALAR](https://servicos.cetesb.sp.gov.br/arcgis/rest/services/QUALAR/CETESB_QUALAR/MapServer).
- A previsão vem da [Open-Meteo](https://open-meteo.com/en/docs/air-quality-api). Ela é calculada por modelo e não corresponde a uma medição da estação.
- Os dados representam o local da estação e podem não refletir as condições de cada rua ou bairro.
- Se uma fonte estiver indisponível ou não tiver leitura para um poluente, o aplicativo informa a ausência do dado.

## Organização do projeto

- `server.py`: servidor local e consulta às fontes de dados.
- `app/index.html`: estrutura da tela.
- `app/styles.css`: aparência e adaptação a telas menores.
- `app/app.js`: consulta, apresentação dos dados e cálculo do IQAr.
- `app/manifest.webmanifest` e `app/service-worker.js`: recursos para instalação e funcionamento como PWA.

## Sobre o projeto

Projeto acadêmico em grupo, desenvolvido para a disciplina de Atividades Práticas Supervisionadas (APS) do curso de Ciência da Computação, em 2026.
