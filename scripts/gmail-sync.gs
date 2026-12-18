/**
 * ============================================================================
 * BudgetFlow — Автоматична Gmail -> Webhook синхронизация на кредитни карти
 * ============================================================================
 *
 * ИНСТРУКЦИИ ЗА НАСТРОЙКА (отнема 3 минути):
 *
 * 1. Отвори https://script.google.com с Gmail акаунта, на който получаваш
 *    имейли от банката/кредитната карта, и натисни "New project" (Нов проект).
 *
 * 2. Изтрий примерния код и постави целия този файл, след което запази (Ctrl+S).
 *
 * 3. Настрой Script Properties (за да НЕ слагаш тайния ключ директно в кода):
 *    - Отвори лявото меню -> "Project Settings" (иконата със зъбно колело)
 *    - Скролни до "Script Properties" -> "Add script property" и добави:
 *      • WEBHOOK_URL    = https://ТВОЯТ-ДОМЕЙН.vercel.app/api/ingest/email
 *      • INGEST_SECRET  = стойността на INGEST_SECRET от Vercel / .env.local
 *      • GMAIL_QUERY    = (по избор) собствен Gmail филтър за банковите имейли
 *
 * 4. Направи първоначален тест:
 *    - Горе избери функцията `syncBankEmails` и натисни "Run" (Изпълни).
 *    - При първото пускане Google ще поиска разрешение за достъп до Gmail и
 *      външни заявки (UrlFetch) -> натисни Review Permissions -> Allow.
 *
 * 5. Добави автоматичен 5-минутен тригер:
 *    - От лявото меню отвори "Triggers" (иконата с часовник)
 *    - Натисни "+ Add Trigger" долу вдясно:
 *      • Choose which function to run: syncBankEmails
 *      • Select event source:          Time-driven
 *      • Select type of time based:    Minutes timer
 *      • Select minute interval:       Every 5 minutes
 *    - Натисни "Save".
 *
 * Скриптът автоматично създава етикет "BudgetFlow/Synced" и маркира вече
 * обработените имейли, така че да не се изпращат повторно.
 * ============================================================================
 */

const SYNCED_LABEL_NAME = 'BudgetFlow/Synced';

const DEFAULT_GMAIL_QUERY =
  '-label:BudgetFlow/Synced newer_than:7d (' +
  'from:dskbank.bg OR from:unicreditgroup.bg OR from:ubb.bg OR from:fibank.bg ' +
  'OR from:postbank.bg OR from:revolut.com OR from:tbibank.bg OR from:procreditbank.bg ' +
  'OR subject:("плащане" OR "транзакция" OR "карта" OR "ПОС" OR "авторизация" OR "card payment" OR "transaction")' +
  ')';

function getOrCreateLabel_(name) {
  let label = GmailApp.getUserLabelByName(name);
  if (!label) {
    label = GmailApp.createLabel(name);
  }
  return label;
}

function syncBankEmails() {
  const props = PropertiesService.getScriptProperties();
  const webhookUrl = props.getProperty('WEBHOOK_URL');
  const ingestSecret = props.getProperty('INGEST_SECRET');
  const query = props.getProperty('GMAIL_QUERY') || DEFAULT_GMAIL_QUERY;

  if (!webhookUrl || !ingestSecret) {
    throw new Error('Липсват WEBHOOK_URL или INGEST_SECRET в Script Properties!');
  }

  const syncedLabel = getOrCreateLabel_(SYNCED_LABEL_NAME);
  const threads = GmailApp.search(query, 0, 25);

  if (threads.length === 0) {
    Logger.log('Няма нови банкови/картови имейли за синхронизиране.');
    return;
  }

  let sentCount = 0;

  for (let i = 0; i < threads.length; i++) {
    const thread = threads[i];
    const messages = thread.getMessages();
    let allSucceeded = true;

    for (let j = 0; j < messages.length; j++) {
      const msg = messages[j];
      const payload = {
        emailId: msg.getId(),
        subject: msg.getSubject() || '',
        body: (msg.getPlainBody() || '').slice(0, 8000),
        receivedAt: msg.getDate().toISOString(),
        sender: msg.getFrom() || '',
      };

      try {
        const res = UrlFetchApp.fetch(webhookUrl, {
          method: 'post',
          contentType: 'application/json',
          headers: {
            'x-ingest-secret': ingestSecret,
          },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true,
        });

        const code = res.getResponseCode();
        const text = res.getContentText();
        Logger.log('Email ' + payload.emailId + ' -> HTTP ' + code + ': ' + text);

        if (code >= 200 && code < 300) {
          sentCount++;
        } else {
          allSucceeded = false;
        }
      } catch (err) {
        Logger.log('Грешка при изпращане на ' + payload.emailId + ': ' + err);
        allSucceeded = false;
      }
    }

    if (allSucceeded) {
      thread.addLabel(syncedLabel);
    }
  }

  Logger.log('Синхронизацията приключи. Обработени съобщения: ' + sentCount);
}
