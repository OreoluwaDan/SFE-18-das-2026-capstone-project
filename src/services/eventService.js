// Event rules for the API. The repository is passed in, never imported.
import { DomainError } from '../domain/errors.js';
import { searchEvents, summarizeEvent } from '../domain/eventSearch.js';
import { newId } from '../domain/ids.js';
import { assertCanPublish, validateEventDetails, validateTierDetails } from '../domain/validation.js';

// The public never sees who owns an event.
function withoutOrganizer({ organizerId, ...event }) {
  return event;
}

const withSeatsLeft = (tier) => ({ ...tier, seatsLeft: tier.capacity - tier.sold });

export function createEventService({ repository }) {
  async function findEvent(eventId) {
    const event = await repository.findEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return event;
  }

  async function summarize(event) {
    return summarizeEvent(withoutOrganizer(event), await repository.listTiersForEvent(event.id));
  }

  // Only the organizer who made an event can change it. The routes already
  // checked that the actor is an organizer; this checks that it is THEIR event.
  function assertOwner(actor, event) {
    if (event.organizerId !== actor.id) {
      throw new DomainError('FORBIDDEN', 'You can only change your own events');
    }
  }

  async function setStatus(actor, eventId, status) {
    const event = await findEvent(eventId);
    assertOwner(actor, event);
    if (status === 'published') {
      assertCanPublish(await repository.listTiersForEvent(eventId));
    }
    return repository.updateEvent({ ...event, status });
  }

  return {
    // actor is the signed-in user: { id, role }.
    async createEvent(actor, input) {
      const event = { id: newId(), organizerId: actor.id, ...validateEventDetails(input), status: 'draft' };
      return repository.insertEvent(event);
    },

    async addTier(actor, eventId, input) {
      assertOwner(actor, await findEvent(eventId));
      const tier = { id: newId(), eventId, ...validateTierDetails(input), sold: 0 };
      return withSeatsLeft(await repository.insertTier(tier));
    },

    publishEvent(actor, eventId) {
      return setStatus(actor, eventId, 'published');
    },

    unpublishEvent(actor, eventId) {
      return setStatus(actor, eventId, 'draft');
    },

    // The organizer's own events, drafts included, each with its tiers.
    async listOwnEvents(actor) {
      const own = (await repository.listEvents()).filter((event) => event.organizerId === actor.id);
      return Promise.all(
        own.map(async (event) => ({
          ...withoutOrganizer(event),
          tiers: (await repository.listTiersForEvent(event.id)).map(withSeatsLeft),
        })),
      );
    },

    async searchPublished(criteria, sortBy) {
      const events = (await repository.listEvents()).filter((e) => e.status === 'published');
      return searchEvents(await Promise.all(events.map(summarize)), criteria, sortBy);
    },

    // To the public, a draft does not exist.
    async getPublishedEvent(eventId) {
      const event = await findEvent(eventId);
      if (event.status !== 'published') throw new DomainError('NOT_FOUND', 'Event not found');
      const tiers = await repository.listTiersForEvent(eventId);
      return { ...(await summarize(event)), tiers: tiers.map(withSeatsLeft) };
    },
  };
}