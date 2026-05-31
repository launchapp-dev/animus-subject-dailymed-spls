# animus-subject-dailymed-spls

DailyMed Structured Product Labels subject backend for Animus.

## Install

```bash
animus plugin install launchapp-dev/animus-subject-dailymed-spls --require-signature
```

## Configuration

Optional environment:

- `DAILYMED_SPLS_API_URL` defaults to `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json`.
- `DAILYMED_SPLS_DRUG_NAME` sets the DailyMed `drug_name` query. Defaults to `aspirin`.
- `DAILYMED_SPLS_NAME_TYPE` sets the DailyMed `name_type` query. Defaults to `both`.
- `DAILYMED_SPLS_QUERY` applies a local text query over SPL title, set id, category, DEA schedule, and boxed warning fields.
- `DAILYMED_SPLS_DOCUMENT_TYPE` filters locally by DailyMed document type.
- `DAILYMED_SPLS_MARKETING_CATEGORY` filters locally by DailyMed marketing category.
- `DAILYMED_SPLS_BOXED_WARNING` filters SPLs by boxed warning. Use `true` or `false`.
- `DAILYMED_SPLS_PAGE` sets the DailyMed API page number. Defaults to `1`.
- `DAILYMED_SPLS_LIMIT` caps each list page between 1 and 100 records. Defaults to `100`.

## Subject Kind

This plugin serves `dailymed.spl` subjects. Subject ids are shaped as:

```text
dailymed.spl:80e58390-69fb-48f7-ad3a-a13f125cd921:11:<encoded-spl-payload>
```

The plugin maps DailyMed SPL JSON records to Animus subjects. SET ID, SPL
version, title, published date, document type, marketing category, DEA schedule,
boxed warning status, DailyMed database publication date, source URL, and raw
decoded metadata are preserved in `custom`.

## Source

The default source is the public DailyMed RESTful API from the U.S. National
Library of Medicine:

- `https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm`
- `https://dailymed.nlm.nih.gov/dailymed/webservices-help/v2/spls_api.cfm`
- `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=aspirin&name_type=both&pagesize=3&page=1`
