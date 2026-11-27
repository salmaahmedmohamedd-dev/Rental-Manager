const { mockClient } = require('aws-sdk-client-mock');
const { EventBridgeClient, PutEventsCommand } = require('@aws-sdk/client-eventbridge');
const { publish } = require('../lib/events');

const ebMock = mockClient(EventBridgeClient);
afterEach(() => { ebMock.reset(); delete process.env.EVENT_BUS_NAME; });

test('with EVENT_BUS_NAME the event is sent to that bus from rental.rent-maintenance', async () => {
  process.env.EVENT_BUS_NAME = 'rental-events';
  ebMock.on(PutEventsCommand).resolves({ FailedEntryCount: 0, Entries: [{ EventId: '1' }] });
  await publish('PaymentRecorded', { a: 1 });
  expect(ebMock.commandCalls(PutEventsCommand)[0].args[0].input).toEqual({
    Entries: [{ Source: 'rental.rent-maintenance', DetailType: 'PaymentRecorded', Detail: '{"a":1}', EventBusName: 'rental-events' }]
  });
});

test('a failed send never throws: the payment is already saved', async () => {
  process.env.EVENT_BUS_NAME = 'rental-events';
  ebMock.on(PutEventsCommand).rejects(new Error('bus down'));
  await expect(publish('PaymentRecorded', { a: 1 })).resolves.toBeUndefined();
  ebMock.on(PutEventsCommand).resolves({ FailedEntryCount: 1, Entries: [{ ErrorCode: 'X' }] });
  await expect(publish('PaymentRecorded', { a: 1 })).resolves.toBeUndefined();
});

test('without a bus (local mode) nothing is sent', async () => {
  await publish('MaintenanceUpdated', { b: 2 });
  expect(ebMock.commandCalls(PutEventsCommand)).toHaveLength(0);
});
